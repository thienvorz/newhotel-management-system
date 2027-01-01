package com.hotelreservation.config;

import com.hotelreservation.dto.hotel.HotelResponse;
import io.lettuce.core.ClientOptions;
import org.springframework.boot.autoconfigure.cache.RedisCacheManagerBuilderCustomizer;
import org.springframework.boot.autoconfigure.data.redis.LettuceClientConfigurationBuilderCustomizer;
import org.springframework.cache.annotation.CachingConfigurer;
import org.springframework.cache.interceptor.CacheErrorHandler;
import org.springframework.cache.interceptor.LoggingCacheErrorHandler;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.data.redis.cache.RedisCacheConfiguration;
import org.springframework.data.redis.serializer.Jackson2JsonRedisSerializer;
import org.springframework.data.redis.serializer.RedisSerializationContext.SerializationPair;

import java.time.Duration;

@Configuration
public class CacheConfig implements CachingConfigurer {

    /** When Redis is down, read from the database instead of failing the request. */
    @Override
    public CacheErrorHandler errorHandler() {
        return new LoggingCacheErrorHandler();
    }

    /** While disconnected, fail at once: by default every command waits out its timeout first. */
    @Bean
    public LettuceClientConfigurationBuilderCustomizer failFastWhenDisconnected() {
        return builder -> builder.clientOptions(builder.build().getClientOptions().orElseGet(ClientOptions::create)
                .mutate().disconnectedBehavior(ClientOptions.DisconnectedBehavior.REJECT_COMMANDS).build());
    }

    /**
     * Redis caches default to JDK serialization, which fails on our DTO records; store JSON instead.
     * transactionAware() evicts after commit: evicting earlier lets a concurrent read put the old
     * value back. The TTL bounds what is left of that race, a read that began before the commit.
     *
     * The prefix holds the version of HotelResponse. While a new release is rolled out, instances
     * with the old and the new structure then keep separate entries instead of reading each other's.
     */
    @Bean
    public RedisCacheManagerBuilderCustomizer hotelCacheAsJson() {
        return builder -> builder.transactionAware().withCacheConfiguration("hotels",
                RedisCacheConfiguration.defaultCacheConfig().prefixCacheNameWith("v2:").entryTtl(Duration.ofMinutes(10)).serializeValuesWith(
                        SerializationPair.fromSerializer(new Jackson2JsonRedisSerializer<>(HotelResponse.class))));
    }
}
