package com.hotelreservation.security;

import com.hotelreservation.domain.User;
import lombok.Getter;
import org.springframework.security.core.authority.SimpleGrantedAuthority;

import java.util.List;

@Getter
public class AccountDetails extends org.springframework.security.core.userdetails.User {

    private final int sessionEpoch;

    AccountDetails(User user) {
        super(user.getEmail(), user.getPassword(), user.isEnabled(), true, true, true,
                List.of(new SimpleGrantedAuthority("ROLE_" + user.getRole().name())));
        this.sessionEpoch = user.getSessionEpoch();
    }
}
