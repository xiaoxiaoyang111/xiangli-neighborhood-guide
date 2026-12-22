if ARGV[3] ~= '' and redis.call('HGET', KEYS[3], ARGV[2]) == ARGV[3] then
    redis.call('HDEL', KEYS[3], ARGV[2])
end
redis.call('XACK', KEYS[1], 'orders', ARGV[1])
redis.call('XDEL', KEYS[1], ARGV[1])
redis.call('DEL', KEYS[2])
return 1
