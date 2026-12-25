import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { AssetKind, Currency, DebtKind, EntryKind, WalletKind } from '@prisma/client';
import { Transform, Type } from 'class-transformer';
import { IsBoolean, IsEnum, IsIn, IsInt, IsOptional, IsString, IsUUID, Length, Matches, Max, Min } from 'class-validator';

const unsigned = /^(0|[1-9]\d{0,14})$/;
const signed = /^(0|-?[1-9]\d{0,14})$/;
const day = /^20\d{2}-\d{2}-\d{2}$/;

export class NamedDto {
  @ApiProperty()
  @Transform(({ value }) => typeof value === 'string' ? value.trim() : value)
  @IsString() @Length(1, 100) name!: string;
}

export class WalletTermsDto extends NamedDto {
  @IsOptional() @Matches(unsigned) creditLimitMinor?: string | null;
  @IsOptional() @IsInt() @Min(1) @Max(31) statementDay?: number | null;
  @IsOptional() @IsInt() @Min(1) @Max(31) dueDay?: number | null;
  @IsOptional() @IsIn(['CARD', 'BNPL']) creditMode?: string | null;
}
export class WalletDto extends WalletTermsDto {
  @ApiProperty({ enum: WalletKind }) @IsEnum(WalletKind) kind!: WalletKind;
  @ApiProperty({ enum: Currency }) @IsEnum(Currency) currency!: Currency;
  @ApiProperty({ example: '1500000' }) @Matches(signed) openingMinor!: string;
  @ApiPropertyOptional({ example: '2026-12-15' }) @IsOptional() @Matches(day) openedOn?: string;
}

export class WalletUpdateDto extends WalletTermsDto {
  @ApiProperty() @IsBoolean() archived!: boolean;
}

export class MovementDto {
  @IsOptional() @IsUUID() categoryId?: string;
  @ApiProperty({ enum: ['INCOME', 'EXPENSE', 'TRANSFER'] })
  @IsIn(['INCOME', 'EXPENSE', 'TRANSFER']) kind!: 'INCOME' | 'EXPENSE' | 'TRANSFER';
  @ApiProperty() @IsUUID() walletId!: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() destinationWalletId?: string;
  @ApiProperty({ example: '150000' }) @Matches(unsigned) amountMinor!: string;
  @ApiProperty({ example: '2026-12-15' }) @Matches(day) occurredOn!: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @Length(1, 80) category?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @Length(1, 500) note?: string;
  @ApiProperty({ description: 'Idempotency UUID. Reuse only for the same operation and payload.' })
  @IsUUID('4') requestId!: string;
}

export class HistoryQuery {
  @ApiPropertyOptional({ enum: EntryKind }) @IsOptional() @IsEnum(EntryKind) kind?: EntryKind;
  @ApiPropertyOptional() @IsOptional() @IsUUID() walletId?: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() debtId?: string;
  @ApiPropertyOptional() @IsOptional() @Matches(day) from?: string;
  @ApiPropertyOptional() @IsOptional() @Matches(day) to?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @Length(1, 100) search?: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() after?: string;
  @ApiPropertyOptional({ default: 25 }) @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100) limit?: number;
}

export class AssetDetailsDto extends NamedDto {
  @ApiProperty({ enum: AssetKind }) @IsEnum(AssetKind) kind!: AssetKind;
  @ApiPropertyOptional() @IsOptional() @IsString() @Length(1, 32) ticker?: string | null;
  @ApiPropertyOptional() @IsOptional() @Matches(unsigned) costMinor?: string | null;
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @IsUUID() includedWalletId?: string | null;
}

export class AssetDto extends AssetDetailsDto {
  @ApiProperty({ enum: Currency }) @IsEnum(Currency) currency!: Currency;
}
export class AssetUpdateDto extends AssetDetailsDto {
  @ApiProperty() @IsBoolean() archived!: boolean;
}

export class ValuationDto {
  @ApiProperty({ example: '3400000' }) @Matches(unsigned) valueMinor!: string;
  @ApiProperty({ example: '2026-12-15' }) @Matches(day) valuedOn!: string;
}

export class DebtDetailsDto extends NamedDto {
  @ApiProperty({ enum: DebtKind }) @IsEnum(DebtKind) kind!: DebtKind;
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @IsInt() @Min(0) @Max(100000) annualRateBps?: number | null;
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @Matches(day) dueOn?: string | null;
}
export class DebtDto extends DebtDetailsDto {
  @ApiProperty({ enum: Currency }) @IsEnum(Currency) currency!: Currency;
  @ApiProperty({ example: '5000000' }) @Matches(unsigned) principalMinor!: string;
}
export class DebtUpdateDto extends DebtDetailsDto {
  @ApiProperty() @IsBoolean() archived!: boolean;
}
export class DebtPaymentDto {
  @ApiProperty() @IsUUID() walletId!: string;
  @ApiProperty({ example: '500000' }) @Matches(unsigned) principalMinor!: string;
  @ApiProperty({ example: '50000' }) @Matches(unsigned) interestMinor!: string;
  @ApiProperty() @Matches(day) occurredOn!: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @Length(1, 500) note?: string;
  @ApiProperty() @IsUUID('4') requestId!: string;
}

export const periods = ['day', 'week', 'month', 'quarter', 'year', 'custom'] as const;
export class DashboardQuery {
  @ApiPropertyOptional({ enum: periods }) @IsOptional() @IsIn(periods) period?: typeof periods[number];
  @ApiPropertyOptional() @IsOptional() @Matches(day) from?: string;
  @ApiPropertyOptional() @IsOptional() @Matches(day) to?: string;
}
