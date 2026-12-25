import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { AssetKind, ContributionFrequency, CostMethod, Currency, GoalKind, PortfolioTradeKind, SavingsKind } from '@prisma/client';
import { IsBoolean, IsEnum, IsIn, IsInt, IsOptional, IsString, IsUUID, Length, Matches, Max, Min } from 'class-validator';
import { NamedDto } from '../finance/dto';
import { decimalPattern } from './calculation';

const amount = /^(0|[1-9]\d{0,14})$/;
const calendar = /^20\d{2}-\d{2}-\d{2}$/;
const ticker = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,23}$/;

export class PortfolioDto extends NamedDto {
  @ApiProperty() @IsUUID() walletId!: string;
  @ApiProperty({ enum: CostMethod }) @IsEnum(CostMethod) costMethod!: CostMethod;
}
export class PortfolioUpdateDto extends NamedDto {
  @ApiProperty() @IsBoolean() archived!: boolean;
}
export class HoldingDto extends NamedDto {
  @ApiProperty() @Matches(ticker) ticker!: string;
  @ApiProperty({ enum: AssetKind }) @IsEnum(AssetKind) kind!: AssetKind;
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @IsInt() @Min(0) @Max(10000) targetBps?: number | null;
}
export class TargetDto {
  @ApiProperty({ nullable: true }) @IsOptional() @IsInt() @Min(0) @Max(10000) targetBps?: number | null;
}
export class TradeDto {
  @ApiProperty() @IsUUID() holdingId!: string;
  @ApiProperty({ enum: PortfolioTradeKind }) @IsEnum(PortfolioTradeKind) kind!: PortfolioTradeKind;
  @ApiProperty({ example: '2.125' }) @Matches(decimalPattern) quantity!: string;
  @ApiProperty() @Matches(amount) grossMinor!: string;
  @ApiProperty() @Matches(amount) feesMinor!: string;
  @ApiProperty() @Matches(amount) taxMinor!: string;
  @ApiProperty() @Matches(calendar) occurredOn!: string;
  @ApiProperty() @IsUUID('4') requestId!: string;
}
export class PriceDto {
  @ApiProperty({ example: '123500.125' }) @Matches(decimalPattern) priceMinor!: string;
  @ApiProperty() @Matches(calendar) valuedOn!: string;
}
export class ContributionDto {
  @ApiProperty() @Matches(amount) amountMinor!: string;
  @ApiProperty() @Matches(calendar) occurredOn!: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @Length(1, 180) note?: string;
  @ApiProperty() @IsUUID('4') requestId!: string;
}

export class PlanDetailsDto extends NamedDto {
  @ApiProperty({ enum: SavingsKind }) @IsEnum(SavingsKind) kind!: SavingsKind;
  @ApiProperty() @Matches(amount) periodicMinor!: string;
  @ApiProperty() @Matches(amount) targetMinor!: string;
  @ApiProperty({ enum: ContributionFrequency }) @IsEnum(ContributionFrequency) frequency!: ContributionFrequency;
  @ApiProperty() @Matches(calendar) startsOn!: string;
  @ApiProperty() @Matches(calendar) endsOn!: string;
  @ApiProperty() @IsInt() @Min(-9900) @Max(10000) annualBps!: number;
  @ApiProperty() @IsInt() @Min(-9900) @Max(10000) lowBps!: number;
  @ApiProperty() @IsInt() @Min(-9900) @Max(10000) highBps!: number;
  @ApiProperty() @IsInt() @Min(0) @Max(10000) inflationBps!: number;
}
export class PlanDto extends PlanDetailsDto {
  @ApiProperty({ enum: Currency }) @IsEnum(Currency) currency!: Currency;
  @ApiProperty() @Matches(amount) initialMinor!: string;
}
export class PlanUpdateDto extends PlanDetailsDto {
  @ApiProperty() @IsBoolean() archived!: boolean;
}

export class GoalDetailsDto extends NamedDto {
  @ApiProperty({ enum: GoalKind }) @IsEnum(GoalKind) kind!: GoalKind;
  @ApiProperty() @Matches(amount) targetMinor!: string;
  @ApiProperty() @Matches(amount) monthlyMinor!: string;
  @ApiProperty() @Matches(calendar) dueOn!: string;
}
export class GoalDto extends GoalDetailsDto {
  @ApiProperty({ enum: Currency }) @IsEnum(Currency) currency!: Currency;
  @ApiProperty() @Matches(amount) initialMinor!: string;
}
export class GoalUpdateDto extends GoalDetailsDto {
  @ApiProperty() @IsBoolean() archived!: boolean;
}

export const calculatorKinds = ['COMPOUND', 'PRESENT_VALUE', 'INFLATION', 'LOAN', 'TARGET'] as const;
export class CalculatorDto {
  @ApiProperty({ enum: calculatorKinds }) @IsIn(calculatorKinds) kind!: typeof calculatorKinds[number];
  @ApiProperty({ enum: Currency }) @IsEnum(Currency) currency!: Currency;
  @ApiProperty() @Matches(amount) amountMinor!: string;
  @ApiProperty() @IsInt() @Min(1) @Max(600) months!: number;
  @ApiProperty() @IsInt() @Min(-9900) @Max(10000) annualBps!: number;
  @ApiPropertyOptional() @IsOptional() @IsInt() @Min(0) @Max(10000) inflationBps?: number;
  @ApiPropertyOptional() @IsOptional() @Matches(amount) monthlyMinor?: string;
  @ApiPropertyOptional() @IsOptional() @Matches(amount) targetMinor?: string;
  @ApiPropertyOptional({ enum: ['START', 'END'] }) @IsOptional() @IsIn(['START', 'END']) timing?: 'START' | 'END';
}
