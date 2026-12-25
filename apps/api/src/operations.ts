import {
  ArgumentsHost, Catch, Controller, ExceptionFilter, ForbiddenException, Get, HttpException, Injectable, Logger, Req,
} from '@nestjs/common';
import { randomUUID, timingSafeEqual } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';

type ObservedRequest = Request & { requestId?: string };

@Injectable()
export class Operations {
  private readonly logger = new Logger('Http');
  private requests = 0;
  private errors = 0;
  private totalMs = 0;
  private readonly started = Date.now();

  observe = (req: ObservedRequest, res: Response, next: NextFunction) => {
    const start = performance.now();
    req.requestId = randomUUID();
    res.setHeader('X-Request-Id', req.requestId);
    res.once('finish', () => {
      const durationMs = Math.round((performance.now() - start) * 100) / 100;
      this.requests++;
      this.totalMs += durationMs;
      if (res.statusCode >= 500) this.errors++;
      if (process.env.HTTP_LOG_ENABLED === 'true' ||
        (process.env.NODE_ENV === 'production' && process.env.HTTP_LOG_ENABLED !== 'false')) {
        this.logger.log(JSON.stringify({
          requestId: req.requestId, method: req.method, status: res.statusCode, durationMs,
        }));
      }
    });
    next();
  };

  snapshot() {
    return {
      uptimeSeconds: Math.floor((Date.now() - this.started) / 1000), requests: this.requests,
      serverErrors: this.errors, totalDurationMs: Math.round(this.totalMs),
    };
  }
}

@Catch()
export class SafeExceptions implements ExceptionFilter {
  private readonly logger = new Logger('RequestError');

  catch(error: unknown, host: ArgumentsHost) {
    const context = host.switchToHttp();
    const response = context.getResponse<Response>();
    const request = context.getRequest<ObservedRequest>();
    if (error instanceof HttpException) {
      const body = error.getResponse();
      response.status(error.getStatus()).json(typeof body === 'string' ? { statusCode: error.getStatus(), message: body } : body);
      return;
    }
    this.logger.error(JSON.stringify({ requestId: request.requestId, code: 'INTERNAL_ERROR' }));
    response.status(500).json({ code: 'INTERNAL_ERROR', message: 'Request failed', requestId: request.requestId });
  }
}

@Controller('health')
export class OperationsController {
  constructor(private readonly operations: Operations) {}

  @Get('metrics')
  metrics(@Req() request: Request) {
    const secret = process.env.OPS_METRICS_TOKEN;
    const provided = request.get('authorization')?.replace(/^Bearer /, '');
    if (!secret || secret.length < 32 || !provided ||
      Buffer.byteLength(secret) !== Buffer.byteLength(provided) ||
      !timingSafeEqual(Buffer.from(secret), Buffer.from(provided))) throw new ForbiddenException();
    return this.operations.snapshot();
  }
}
