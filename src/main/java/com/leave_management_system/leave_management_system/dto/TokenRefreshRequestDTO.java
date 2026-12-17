package com.leave_management_system.leave_management_system.dto;

public class TokenRefreshRequestDTO {

    // Optional in request body when HttpOnly cookie transport (X-Auth-Transport: cookie) is active
    private String refreshToken;

    public String getRefreshToken() {
        return refreshToken;
    }

    public void setRefreshToken(String refreshToken) {
        this.refreshToken = refreshToken;
    }
}
