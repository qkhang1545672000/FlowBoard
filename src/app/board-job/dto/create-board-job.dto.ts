import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsDateString,
  IsNotEmpty,
  IsOptional,
  IsString,
} from 'class-validator';

export class CreateBoardJobDto {
  @ApiProperty({ description: 'Nội dung hạng mục / mốc kiểm tra trên Board' })
  @IsString()
  @IsNotEmpty()
  content: string;

  @ApiPropertyOptional({ description: 'Thời gian bắt đầu (ISO string)' })
  @IsOptional()
  @IsDateString()
  startDate?: string;

  @ApiPropertyOptional({ description: 'Hạn kiểm tra/nghiệm thu (ISO string)' })
  @IsOptional()
  @IsDateString()
  dueDate?: string;
}
