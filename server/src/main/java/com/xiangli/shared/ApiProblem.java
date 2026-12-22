package com.xiangli.shared;

import org.springframework.http.HttpStatus;
import org.springframework.web.ErrorResponseException;
import org.springframework.http.ProblemDetail;

public class ApiProblem extends ErrorResponseException {
    public ApiProblem(HttpStatus status, String code, String message) {
        super(status, ProblemDetail.forStatusAndDetail(status, message), null);
        getBody().setProperty("code", code);
    }

    public static ApiProblem missing(String code, String message) {
        return new ApiProblem(HttpStatus.NOT_FOUND, code, message);
    }

    public static ApiProblem conflict(String code, String message) {
        return new ApiProblem(HttpStatus.CONFLICT, code, message);
    }
}
