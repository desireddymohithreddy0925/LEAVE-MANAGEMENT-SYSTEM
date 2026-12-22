package com.leave_management_system.leave_management_system.security;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.datatype.jsr310.JavaTimeModule;
import com.leave_management_system.leave_management_system.config.properties.AppProperties;
import com.leave_management_system.leave_management_system.dto.ErrorResponseDTO;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpMethod;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.lang.Nullable;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;

import java.io.IOException;
import java.time.Instant;
import java.util.Iterator;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

/**
 * Per-IP HTTP rate limiting filter enforcing tighter thresholds on authentication endpoints
 * than general API routes. Uses ClientIpResolver to prevent X-Forwarded-For spoofing bypasses.
 */
@Component
public class RateLimitingFilter extends OncePerRequestFilter {

    private static final Logger log = LoggerFactory.getLogger(RateLimitingFilter.class);

    private final ClientIpResolver clientIpResolver;
    private final AppProperties appProperties;
    private final ObjectMapper objectMapper = new ObjectMapper().registerModule(new JavaTimeModule());
    private final ConcurrentHashMap<String, WindowCounter> counters = new ConcurrentHashMap<>();

    @Autowired
    public RateLimitingFilter(@Nullable ClientIpResolver clientIpResolver,
                              @Nullable AppProperties appProperties) {
        this.clientIpResolver = clientIpResolver;
        this.appProperties = appProperties;
    }

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain filterChain)
            throws ServletException, IOException {

        AppProperties.RateLimitProperties config = resolveConfig();
        if (!config.isEnabled()) {
            filterChain.doFilter(request, response);
            return;
        }

        String uri = request.getRequestURI();
        if (uri == null || !uri.startsWith("/api/") || HttpMethod.OPTIONS.matches(request.getMethod())) {
            filterChain.doFilter(request, response);
            return;
        }

        boolean authEndpoint = isAuthRateLimitedPath(uri);
        int limit = authEndpoint ? config.getAuthMaxRequests() : config.getApiMaxRequests();
        long windowMs = Math.max(1L, config.getWindowSeconds()) * 1000L;
        String bucketName = authEndpoint ? "AUTH" : "API";
        String clientIp = clientIpResolver != null ? clientIpResolver.resolveClientIp(request) : request.getRemoteAddr();
        if (clientIp == null || clientIp.isBlank()) {
            clientIp = "unknown";
        }

        long now = Instant.now().toEpochMilli();
        evictIfNeeded(now, windowMs, config.getMaxTrackedClients());

        String bucketKey = bucketName + ":" + clientIp;
        WindowCounter counter = counters.computeIfAbsent(bucketKey, k -> new WindowCounter(now));
        ConsumeResult result = counter.tryConsume(now, windowMs, limit);

        response.setHeader("X-RateLimit-Limit", String.valueOf(limit));
        response.setHeader("X-RateLimit-Remaining", String.valueOf(result.remaining()));

        if (!result.allowed()) {
            long retryAfterSeconds = Math.max(1L, (result.resetAtMs() - now + 999L) / 1000L);
            response.setHeader("Retry-After", String.valueOf(retryAfterSeconds));
            response.setStatus(HttpStatus.TOO_MANY_REQUESTS.value());
            response.setContentType(MediaType.APPLICATION_JSON_VALUE);

            log.warn("Rate limit exceeded - IP: {}, Bucket: {}, Path: {}, Limit: {}/{}s",
                    LogSanitizer.sanitize(clientIp), bucketName, LogSanitizer.sanitize(uri), limit, config.getWindowSeconds());

            ErrorResponseDTO error = new ErrorResponseDTO(
                    HttpStatus.TOO_MANY_REQUESTS.value(),
                    "Too Many Requests",
                    "Rate limit exceeded. Please retry after " + retryAfterSeconds + " seconds."
            );
            objectMapper.writeValue(response.getOutputStream(), error);
            return;
        }

        filterChain.doFilter(request, response);
    }

    private boolean isAuthRateLimitedPath(String uri) {
        return uri.equals("/api/auth/login")
                || uri.equals("/api/auth/register")
                || uri.equals("/api/auth/refresh")
                || uri.equals("/api/auth/logout")
                || uri.equals("/api/auth/change-password");
    }

    private AppProperties.RateLimitProperties resolveConfig() {
        if (appProperties != null && appProperties.getSecurity() != null
                && appProperties.getSecurity().getRateLimit() != null) {
            return appProperties.getSecurity().getRateLimit();
        }
        return new AppProperties.RateLimitProperties();
    }

    private void evictIfNeeded(long now, long windowMs, int maxTrackedClients) {
        if (counters.size() < maxTrackedClients) {
            return;
        }
        Iterator<Map.Entry<String, WindowCounter>> it = counters.entrySet().iterator();
        while (it.hasNext()) {
            Map.Entry<String, WindowCounter> entry = it.next();
            if (entry.getValue().isExpired(now, windowMs)) {
                it.remove();
            }
        }
        if (counters.size() >= maxTrackedClients) {
            Iterator<String> trimIt = counters.keySet().iterator();
            int toRemove = Math.max(1, counters.size() / 4);
            while (trimIt.hasNext() && toRemove > 0) {
                trimIt.next();
                trimIt.remove();
                toRemove--;
            }
        }
    }

    public void clearBuckets() {
        counters.clear();
    }

    public int getTrackedBucketCount() {
        return counters.size();
    }

    private record ConsumeResult(boolean allowed, int remaining, long resetAtMs) {}

    private static final class WindowCounter {
        private long windowStartMs;
        private int count;

        private WindowCounter(long now) {
            this.windowStartMs = now;
            this.count = 0;
        }

        private synchronized ConsumeResult tryConsume(long now, long windowMs, int limit) {
            if (now - windowStartMs >= windowMs) {
                windowStartMs = now;
                count = 0;
            }
            if (count >= limit) {
                return new ConsumeResult(false, 0, windowStartMs + windowMs);
            }
            count++;
            return new ConsumeResult(true, Math.max(0, limit - count), windowStartMs + windowMs);
        }

        private synchronized boolean isExpired(long now, long windowMs) {
            return now - windowStartMs >= windowMs;
        }
    }
}
