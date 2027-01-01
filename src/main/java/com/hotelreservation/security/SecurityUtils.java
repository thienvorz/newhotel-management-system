package com.hotelreservation.security;

import com.hotelreservation.domain.Hotel;
import com.hotelreservation.domain.User;
import com.hotelreservation.exception.BusinessException;
import com.hotelreservation.repository.UserRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.stereotype.Component;

/** Resolves the currently authenticated user from the security context and checks hotel ownership. */
@Component
@RequiredArgsConstructor
public class SecurityUtils {

    private final UserRepository userRepository;

    public Long currentUserId() {
        String email = currentEmail();
        User user = userRepository.findByEmail(email)
                .orElseThrow(() -> new BusinessException("Not authenticated", HttpStatus.UNAUTHORIZED));
        return user.getId();
    }

    public String currentEmail() {
        var auth = SecurityContextHolder.getContext().getAuthentication();
        if (auth == null || !auth.isAuthenticated()) {
            throw new BusinessException("Not authenticated", HttpStatus.UNAUTHORIZED);
        }
        return auth.getName();
    }

    public boolean isAdmin() {
        return SecurityContextHolder.getContext().getAuthentication().getAuthorities().stream()
                .anyMatch(a -> a.getAuthority().equals("ROLE_ADMIN"));
    }

    /** Admins may change any hotel, managers only their own. */
    public void requireCanManage(Hotel hotel) {
        if (!isAdmin() && !hotel.getManager().getEmail().equals(currentEmail())) {
            throw new AccessDeniedException("Not the manager of hotel " + hotel.getId());
        }
    }
}
