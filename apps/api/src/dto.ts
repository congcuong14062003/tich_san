import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsEmail, IsIn, IsString, Length, Matches, ValidateIf } from 'class-validator';

export class EmailDto {
  @ApiProperty()
  @Transform(({ value }) => typeof value === 'string' ? value.trim().toLowerCase() : value)
  @IsEmail() @Length(3, 254) email!: string;
}

export class LoginDto extends EmailDto {
  @ApiProperty({ minLength: 12, maxLength: 128, writeOnly: true })
  @IsString() @Length(12, 128) password!: string;

  @ApiPropertyOptional({ writeOnly: true })
  @ValidateIf((_, value) => value !== undefined)
  @IsString() @Matches(/^(?:\d{6}|[a-fA-F0-9]{24})$/) code?: string;
}

export class RegisterDto extends EmailDto {
  @ApiProperty({ minLength: 12, maxLength: 128, writeOnly: true })
  @IsString() @Length(12, 128) password!: string;

  @ApiProperty()
  @Transform(({ value }) => typeof value === 'string' ? value.trim() : value)
  @IsString() @Length(1, 100) name!: string;
}

export class TokenDto {
  @ApiProperty({ writeOnly: true })
  @IsString() @Matches(/^[\w-]{43}$/) token!: string;
}

export class ResetDto extends TokenDto {
  @ApiProperty({ minLength: 12, maxLength: 128, writeOnly: true })
  @IsString() @Length(12, 128) password!: string;
}

export class PasswordDto {
  @ApiProperty({ writeOnly: true })
  @IsString() @Length(12, 128) password!: string;
}

export class ConfirmDto extends PasswordDto {
  @ApiPropertyOptional({ writeOnly: true })
  @ValidateIf((_, value) => value !== undefined)
  @IsString() @Matches(/^(?:\d{6}|[a-fA-F0-9]{24})$/) code?: string;
}

export class ChangePasswordDto extends ConfirmDto {
  @ApiProperty({ minLength: 12, maxLength: 128, writeOnly: true })
  @IsString() @Length(12, 128) newPassword!: string;
}

export class TotpDto {
  @ApiProperty({ writeOnly: true })
  @IsString() @Matches(/^\d{6}$/) code!: string;
}

export class ProfileDto {
  @ApiProperty()
  @Transform(({ value }) => typeof value === 'string' ? value.trim() : value)
  @IsString() @Length(1, 100) name!: string;

  @ApiProperty({ enum: ['vi', 'en'] })
  @IsIn(['vi', 'en']) locale!: 'vi' | 'en';

  @ApiProperty({ enum: ['VND', 'USD', 'EUR', 'JPY'] })
  @IsIn(['VND', 'USD', 'EUR', 'JPY']) currency!: 'VND' | 'USD' | 'EUR' | 'JPY';
}
