import { ApiError, ErrorCode, ValidationError } from "@intellisirn/api-utils";

export const transformValidationErrors = (errors: ValidationError[]): ApiError[] => {
    return errors.map(error => ({
        code: error.code || ErrorCode.UNPROCESSABLE_ENTITY,
        message: error.message,
        field: error.field
    }));
};