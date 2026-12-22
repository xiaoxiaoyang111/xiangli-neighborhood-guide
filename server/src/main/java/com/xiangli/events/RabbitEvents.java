package com.xiangli.events;

import com.rabbitmq.client.Channel;
import java.io.IOException;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.TimeUnit;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.amqp.core.*;
import org.springframework.amqp.rabbit.annotation.RabbitListener;
import org.springframework.amqp.rabbit.connection.CorrelationData;
import org.springframework.amqp.rabbit.core.RabbitTemplate;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.scheduling.annotation.Scheduled;
import tools.jackson.databind.ObjectMapper;

@Configuration(proxyBeanMethods = false)
@ConditionalOnProperty(name = "xiangli.events.enabled", havingValue = "true")
class RabbitEvents {
    static final String DOMAIN = "xiangli.events";
    static final String NOTIFICATIONS = "xiangli.notifications";
    static final String STATISTICS = "xiangli.statistics";
    static final String DEAD = "xiangli.dead";
    private static final Logger LOG = LoggerFactory.getLogger(RabbitEvents.class);

    private final Outbox outbox;
    private final RabbitTemplate rabbit;
    private final ObjectMapper json;

    RabbitEvents(Outbox outbox, RabbitTemplate rabbit, ObjectMapper json) {
        this.outbox = outbox;
        this.rabbit = rabbit;
        this.json = json;
    }

    @Bean
    Declarables eventTopology() {
        var domain = new TopicExchange(DOMAIN);
        var dead = new DirectExchange(DEAD);
        var notification = workQueue(NOTIFICATIONS);
        var statistics = workQueue(STATISTICS);
        var deadLetters = QueueBuilder.durable(DEAD).quorum().build();
        return new Declarables(List.of(domain, dead, notification, statistics, deadLetters,
                BindingBuilder.bind(notification).to(domain).with("voucher.issued.v1"),
                BindingBuilder.bind(notification).to(domain).with("voucher.redeemed.v1"),
                BindingBuilder.bind(notification).to(domain).with("report.resolved.v1"),
                BindingBuilder.bind(notification).to(domain).with("voucher.refunded.v1"),
                BindingBuilder.bind(statistics).to(domain).with("voucher.redeemed.v1"),
                BindingBuilder.bind(deadLetters).to(dead).with(DEAD)));
    }

    private static Queue workQueue(String name) {
        return QueueBuilder.durable(name).quorum().withArgument("x-delivery-limit", 3)
                .withArgument("x-dead-letter-strategy", "at-least-once").overflow(QueueBuilder.Overflow.rejectPublish)
                .deadLetterExchange(DEAD).deadLetterRoutingKey(DEAD).build();
    }

    @Scheduled(fixedDelay = 1000)
    void deliver() {
        for (String id : outbox.candidates()) {
            String lease = UUID.randomUUID().toString();
            if (!outbox.lease(id, lease)) continue;
            try {
                var event = outbox.event(id);
                var correlation = new CorrelationData(id + ":" + lease);
                Message message = MessageBuilder.withBody(json.writeValueAsBytes(event))
                        .setMessageId(id).setContentType("application/json").setDeliveryMode(MessageDeliveryMode.PERSISTENT).build();
                rabbit.send(DOMAIN, event.eventType().route, message, correlation);
                var confirmation = correlation.getFuture().get(4, TimeUnit.SECONDS);
                if (!confirmation.ack() || correlation.getReturned() != null) {
                    throw new IllegalStateException("RabbitMQ did not confirm a routed publication");
                }
                outbox.published(id, lease);
            } catch (InterruptedException interrupted) {
                Thread.currentThread().interrupt();
                return;
            } catch (Exception failure) {
                LOG.warn("Outbox delivery failed for {}: {}", id, failure.getClass().getSimpleName());
                outbox.failed(id, lease, failure.getClass().getSimpleName());
            }
        }
    }

    @RabbitListener(queues = NOTIFICATIONS, ackMode = "MANUAL")
    void notify(Message message, Channel channel) throws IOException {
        project("notifications", message, channel);
    }

    @RabbitListener(queues = STATISTICS, ackMode = "MANUAL")
    void statistics(Message message, Channel channel) throws IOException {
        project("statistics", message, channel);
    }

    @RabbitListener(queues = DEAD, ackMode = "MANUAL")
    void deadLetter(Message message, Channel channel) throws IOException {
        long tag = message.getMessageProperties().getDeliveryTag();
        try {
            var properties = message.getMessageProperties();
            String id = UUID.fromString(properties.getMessageId()).toString();
            var deaths = properties.getXDeathHeader();
            String source = deaths == null || deaths.isEmpty() ? "unknown" : String.valueOf(deaths.getFirst().get("queue"));
            outbox.deadLetter(id, source);
        } catch (IllegalArgumentException | NullPointerException invalid) {
            LOG.warn("Dead letter has an invalid event ID", invalid);
            channel.basicReject(tag, false);
            return;
        }
        channel.basicAck(tag, false);
    }

    private void project(String consumer, Message message, Channel channel) throws IOException {
        long tag = message.getMessageProperties().getDeliveryTag();
        Outbox.Event event;
        try {
            event = json.readValue(message.getBody(), Outbox.Event.class);
        } catch (RuntimeException invalid) {
            LOG.warn("Invalid {} event {}", consumer, message.getMessageProperties().getMessageId());
            channel.basicReject(tag, false);
            return;
        }
        try {
            outbox.project(consumer, event);
        } catch (RuntimeException failure) {
            boolean retry = !Boolean.TRUE.equals(message.getMessageProperties().isRedelivered());
            LOG.warn("Failed {} projection for {} (retry: {})", consumer, event.eventId(), retry, failure);
            channel.basicReject(tag, retry);
            return;
        }
        channel.basicAck(tag, false);
    }
}
