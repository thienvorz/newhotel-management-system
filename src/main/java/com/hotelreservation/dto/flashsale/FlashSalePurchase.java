package com.hotelreservation.dto.flashsale;

import com.hotelreservation.domain.enums.PaymentGateway;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotNull;

public record FlashSalePurchase(@Min(1) int guests, @NotNull PaymentGateway gateway) {}
