package com.hotelreservation.controller;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.hotelreservation.exception.BusinessException;
import com.hotelreservation.payment.PaymentWebhook;
import com.hotelreservation.payment.WebhookSignature;
import com.hotelreservation.service.PaymentWebhookService;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.io.IOException;

@Tag(name = "Payment webhooks")
@RestController
@RequestMapping("/api/v1/payments/webhook")
@RequiredArgsConstructor
public class PaymentWebhookController {

    private final WebhookSignature signature;
    private final ObjectMapper objectMapper;
    private final PaymentWebhookService webhookService;

    /** Takes raw bytes because the signature covers the exact body, not its parsed form. */
    @Operation(summary = "Payment outcome from the gateway (authenticated by signature, not by token)")
    @PostMapping
    public ResponseEntity<Void> receive(@RequestBody byte[] body,
                                        @RequestHeader(value = WebhookSignature.HEADER, required = false) String header) {
        if (!signature.isValid(header, body)) {
            throw new BusinessException("Invalid webhook signature", HttpStatus.UNAUTHORIZED);
        }
        webhookService.handle(parse(body));
        return ResponseEntity.ok().build();
    }

    private PaymentWebhook parse(byte[] body) {
        try {
            PaymentWebhook webhook = objectMapper.readValue(body, PaymentWebhook.class);
            if (webhook.eventId() != null && webhook.reservationId() != null
                    && webhook.outcome() != null && webhook.amount() != null) {
                return webhook;
            }
        } catch (IOException e) {
            // Falls through to the same 400 as a missing field.
        }
        throw new BusinessException("Malformed webhook", HttpStatus.BAD_REQUEST);
    }
}
