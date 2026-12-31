package com.hotelreservation.config;

import com.hotelreservation.dto.hotel.HotelResponse;
import org.springframework.boot.autoconfigure.cache.RedisCacheManagerBuilderCustomizer;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.data.redis.cache.RedisCacheConfiguration;
import org.springframework.data.redis.serializer.Jackson2JsonRedisSerializer;
import org.springframework.data.redis.serializer.RedisSerializationContext.SerializationPair;

import java.time.Duration;

@Configuration
public class CacheConfig {

    /**
     * Redis caches default to JDK serialization, which fails on our DTO records; store JSON instead.
     * transactionAware() evicts after commit: evicting earlier lets a concurrent read put the old
     * value back. The TTL bounds what is left of that race, a read that began before the commit.
     */
    @Bean
    public RedisCacheManagerBuilderCustomizer hotelCacheAsJson() {
        return builder -> builder.transactionAware().withCacheConfiguration("hotels",
                RedisCacheConfiguration.defaultCacheConfig().entryTtl(Duration.ofMinutes(10)).serializeValuesWith(
                        SerializationPair.fromSerializer(new Jackson2JsonRedisSerializer<>(HotelResponse.class))));
    }
}
