local current = redis.call('HGET', KEYS[2], ARGV[1])
if current then return current end
local stock = tonumber(redis.call('GET', KEYS[1]))
if not stock then return 'UNAVAILABLE' end
local clock = redis.call('TIME')
local now = tonumber(clock[1]) * 1000 + math.floor(tonumber(clock[2]) / 1000)
if now < tonumber(ARGV[4]) then return 'UPCOMING' end
if now >= tonumber(ARGV[5]) then return 'ENDED' end
if stock < 1 then return 'SOLD_OUT' end
redis.call('XADD', KEYS[3], '*', 'userId', ARGV[1], 'orderId', ARGV[2], 'voucherId', ARGV[3], 'acceptedAt', tostring(now))
redis.call('DECR', KEYS[1])
redis.call('HSET', KEYS[2], ARGV[1], ARGV[2])
redis.call('SET', KEYS[4], ARGV[1] .. ':' .. ARGV[3])
return ARGV[2]
