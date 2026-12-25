import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { BillingPlanCode, PaymentState } from '@prisma/client';
import { Transform, Type } from 'class-transformer';
import { IsBoolean, IsEnum, IsIn, IsInt, IsOptional, IsString, IsUUID, Length, Matches, Max, Min } from 'class-validator';

export class CheckoutDto {
  @ApiProperty({ enum: BillingPlanCode }) @IsEnum(BillingPlanCode) planCode!: BillingPlanCode;
  @ApiProperty() @IsUUID('4') requestKey!: string;
}
export class PageOrdersQuery {
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(2147483647) before?: number;
}
export class AdminOrdersQuery extends PageOrdersQuery {
  @ApiPropertyOptional({ enum: PaymentState }) @IsOptional() @IsEnum(PaymentState) state?: PaymentState;
  @IsOptional() @IsString() @Length(1, 100) search?: string;
  @IsOptional() @Matches(/^20[0-9]{2}-(0[1-9]|1[0-2])$/) month?: string;
  @IsOptional() @IsIn(['ALL', 'LIVE', 'DEMO']) dataSet?: 'ALL' | 'LIVE' | 'DEMO';
}
export class AdminPeopleQuery {
  @IsOptional() @IsUUID() after?: string;
  @IsOptional() @IsString() @Length(1, 100) search?: string;
  @IsOptional() @IsIn(['FREE', 'PREMIUM']) tier?: 'FREE' | 'PREMIUM';
  @IsOptional() @IsEnum(BillingPlanCode) planCode?: BillingPlanCode;
  @IsOptional() @IsIn(['ACTIVE', 'SCHEDULED', 'EXPIRED', 'REVOKED']) status?: 'ACTIVE' | 'SCHEDULED' | 'EXPIRED' | 'REVOKED';
  @IsOptional() @IsIn(['ALL', 'LIVE', 'DEMO']) dataSet?: 'ALL' | 'LIVE' | 'DEMO';
}
export class GrantSubscriptionDto {
  @IsUUID() userId!: string;
  @IsEnum(BillingPlanCode) planCode!: BillingPlanCode;
  @IsInt() @Min(1) @Max(366) days!: number;
  @IsString() @Length(4, 180) reason!: string;
  @IsUUID('4') requestId!: string;
}
export class RevokeSubscriptionDto {
  @IsString() @Length(4, 180) reason!: string;
}
export class RevenueQuery {
  @ApiPropertyOptional({ example: '2026-12' }) @IsOptional() @Matches(/^20\d{2}-(0[1-9]|1[0-2])$/) month?: string;
  @IsOptional() @IsIn(['ALL', 'LIVE', 'DEMO']) dataSet?: 'ALL' | 'LIVE' | 'DEMO';
}
export class PlanEditDto {
  @ApiProperty() @Matches(/^[1-9]\d{0,8}$/) amountMinor!: string;
  @ApiProperty() @IsBoolean() listed!: boolean;
}
export class RefundDto {
  @ApiProperty()
  @Transform(({ value }) => typeof value === 'string' ? value.trim() : value)
  @IsString() @Length(4, 100) @Matches(/^[A-Za-z0-9][A-Za-z0-9._:/-]+$/) reference!: string;
}
export class CsvQuery {
  @ApiPropertyOptional() @IsOptional() @Matches(/^20\d{2}-\d{2}-\d{2}$/) from?: string;
  @ApiPropertyOptional() @IsOptional() @Matches(/^20\d{2}-\d{2}-\d{2}$/) to?: string;
}
