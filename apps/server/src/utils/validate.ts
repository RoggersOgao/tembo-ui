// utils/validate.ts
//
// The string rules of request-validation.ts, as one call: the checked values, or a 400 that names each wrong field.

import type { Request } from 'express';
import { createErrorResponse } from '@intellisirn/api-utils';
import { validateRequestBody, validateRequestQuery, type ValidationRules } from '../middlewares/request-validation';
import { transformValidationErrors } from './transform-validation-errors';

export class ValidationFailed extends Error {
    constructor(public body: ReturnType<typeof createErrorResponse>) {
        super(body.message);
    }
}

async function check<T>(run: typeof validateRequestBody, req: Request, rules: ValidationRules): Promise<T> {
    const result = await run(req, rules);
    if (result.isValid) return result.data as T;
    throw new ValidationFailed(
        createErrorResponse(transformValidationErrors(result.errors as never), {
            message: result.errors[0]?.message ?? 'Some values are not valid',
        }),
    );
}

export const checkBody = <T>(req: Request, rules: ValidationRules) => check<T>(validateRequestBody, req, rules);
export const checkQuery = <T>(req: Request, rules: ValidationRules) => check<T>(validateRequestQuery, req, rules);
