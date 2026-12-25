import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsBoolean, IsEnum, IsIn, IsInt, IsOptional, IsString, IsUUID, Length, Matches, Max, Min } from 'class-validator';
import { Currency } from '@prisma/client';
import { NamedDto } from '../finance/dto';
const amount = /^(0|[1-9][0-9]{0,14})$/;
const signed = /^(0|-?[1-9][0-9]{0,14})$/;
const date = /^20[0-9]{2}-[0-9]{2}-[0-9]{2}$/;
export class FlowQuery {
  @IsOptional() @Matches(/^20[0-9]{2}-(0[1-9]|1[0-2])$/) month?: string;
  @IsOptional() @IsEnum(Currency) currency?: Currency;
}
export class CategoryDto extends NamedDto {
  @IsIn(['INCOME', 'EXPENSE']) kind!: 'INCOME' | 'EXPENSE';
  @IsIn(['ACTIVE', 'PASSIVE', 'BUSINESS']) incomeKind!: string;
  @IsBoolean() essential!: boolean;
  @IsIn(['NEC', 'LTSS', 'EDUC', 'PLAY', 'FFA', 'GIVE']) jar!: string;
  @IsOptional() @IsBoolean() archived?: boolean;
}
export class BudgetDto extends NamedDto {
  @Matches(/^20[0-9]{2}-(0[1-9]|1[0-2])$/) month!: string;
  @IsEnum(Currency) currency!: Currency;
  @Matches(amount) limitMinor!: string;
  @IsOptional() @IsUUID() categoryId?: string | null;
  @IsOptional() @IsBoolean() archived?: boolean;
}
export class RebalanceDto {
  @IsUUID() sourceId!: string;
  @IsUUID() destinationId!: string;
  @Matches(amount) amountMinor!: string;
  @IsUUID('4') requestId!: string;
}
export class TemplateDto extends NamedDto {
  @IsIn(['INCOME', 'EXPENSE']) kind!: 'INCOME' | 'EXPENSE';
  @IsUUID() walletId!: string;
  @IsOptional() @IsUUID() categoryId?: string | null;
  @Matches(amount) amountMinor!: string;
  @IsOptional() @IsInt() @Min(0) @Max(10000) businessCostBps?: number | null;
  @IsOptional() @IsBoolean() archived?: boolean;
}
export class RoutineDto extends NamedDto {
  @IsIn(['INCOME', 'EXPENSE', 'TRANSFER']) kind!: 'INCOME' | 'EXPENSE' | 'TRANSFER';
  @IsUUID() walletId!: string;
  @IsOptional() @IsUUID() destinationWalletId?: string | null;
  @IsOptional() @IsUUID() categoryId?: string | null;
  @Matches(amount) amountMinor!: string;
  @IsIn(['DAILY', 'WEEKLY', 'MONTHLY', 'YEARLY']) frequency!: string;
  @Matches(date) startsOn!: string;
  @IsBoolean() autoExecute!: boolean;
  @IsOptional() @IsBoolean() active?: boolean;
}
export class RunDto {
  @IsUUID('4') requestId!: string;
  @Matches(date) occurredOn!: string;
}
export class PreferencesDto {
  @IsInt() @Min(1) @Max(28) financialDay!: number;
  @IsOptional() @IsUUID() defaultWalletId?: string | null;
  @IsArray() @ArrayMinSize(6) @ArrayMaxSize(6) @IsInt({ each: true }) @Min(0, { each: true }) @Max(10000, { each: true }) jars!: number[];
}
export class AlertReadDto {
  @IsArray() @ArrayMaxSize(100) @IsString({ each: true }) @Length(1, 100, { each: true }) ids!: string[];
}
export class ReconcileDto extends RunDto {
  @IsUUID() walletId!: string;
  @Matches(signed) actualMinor!: string;
  @IsString() @Length(4, 180) reason!: string;
}
export class CommandPreviewDto {
  @IsString() @Length(3, 2000) text!: string;
}
export class CommandDto extends CommandPreviewDto {
  @IsUUID('4') requestId!: string;
  @IsUUID() walletId!: string;
  @IsOptional() @IsUUID() categoryId?: string | null;
  @IsOptional() @IsUUID() repaymentWalletId?: string;
  @IsOptional() @Matches(date) occurredOn?: string;
}
export class CollectDto extends RunDto {
  @IsUUID() walletId!: string;
  @Matches(amount) amountMinor!: string;
  @IsOptional() @Matches(amount) interestMinor?: string;
  @IsOptional() @IsString() @Length(0, 500) note?: string;
}
export class LendDto extends RunDto {
  @IsString() @Length(1, 100) name!: string;
  @IsUUID() walletId!: string;
  @Matches(amount) amountMinor!: string;
  @IsOptional() @Matches(date) dueOn?: string;
  @IsOptional() @IsString() @Length(0, 500) note?: string;
}
export class ActionQuery {
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100) limit?: number;
}
