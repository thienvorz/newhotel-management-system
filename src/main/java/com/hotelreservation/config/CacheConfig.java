package com.hotelreservation.config;

import com.hotelreservation.dto.hotel.HotelResponse;
import org.springframework.boot.autoconfigure.cache.RedisCacheManagerBuilderCustomizer;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.data.redis.cache.RedisCacheConfiguration;
import org.springframework.data.redis.serializer.Jackson2JsonRedisSerializer;
import org.springframework.data.redis.serializer.RedisSerializationContext.SerializationPair;

@Configuration
public class CacheConfig {

    /** Redis caches default to JDK serialization, which fails on our DTO records; store JSON instead. */
    @Bean
    public RedisCacheManagerBuilderCustomizer hotelCacheAsJson() {
        return builder -> builder.withCacheConfiguration("hotels",
                RedisCacheConfiguration.defaultCacheConfig().serializeValuesWith(
                        SerializationPair.fromSerializer(new Jackson2JsonRedisSerializer<>(HotelResponse.class))));
    }
}
