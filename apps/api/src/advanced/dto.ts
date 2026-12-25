import { Transform, Type } from 'class-transformer';
import { IsBoolean, IsEmail, IsEnum, IsIn, IsInt, IsOptional, IsString, IsUUID, Length, Matches, Max, Min } from 'class-validator';
import { Currency } from '@prisma/client';

export class FireDto {
  @IsEnum(Currency) currency!: Currency;
  @IsInt() @Min(18) @Max(99) age!: number;
  @IsInt() @Min(18) @Max(100) retirementAge!: number;
  @Matches(/^(0|[1-9]\d{0,14})$/) assetsMinor!: string;
  @Matches(/^(0|[1-9]\d{0,14})$/) monthlyIncomeMinor!: string;
  @Matches(/^[1-9]\d{0,14}$/) monthlyExpensesMinor!: string;
  @IsInt() @Min(-9000) @Max(3000) annualBps!: number;
  @IsInt() @Min(0) @Max(2000) inflationBps!: number;
  @IsInt() @Min(100) @Max(1000) withdrawalBps!: number;
}
export class FamilyDto { @Transform(({ value }) => typeof value === 'string' ? value.trim() : value) @IsString() @Length(1, 100) name!: string; }
export class InviteDto {
  @IsEmail() @Length(3, 254) email!: string;
  @IsIn(['MEMBER', 'VIEWER']) role!: 'MEMBER' | 'VIEWER';
}
export class MemberDto { @IsIn(['MEMBER', 'VIEWER']) role!: 'MEMBER' | 'VIEWER'; }
export class AcceptDto { @IsString() @Matches(/^[\w-]{43}$/) token!: string; }
export class ReportDto {
  @Matches(/^20\d{2}-\d{2}-\d{2}$/) from!: string;
  @Matches(/^20\d{2}-\d{2}-\d{2}$/) to!: string;
}
export class AssistantDto {
  @IsUUID('4') requestId!: string;
  @IsString() @Length(1, 1000) question!: string;
  @IsBoolean() consent!: boolean;
}
export class AssistantHistoryDto {
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(30) limit = 10;
}