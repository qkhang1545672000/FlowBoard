import { PartialType } from '@nestjs/swagger';
import { CreateBoardJobDto } from './create-board-job.dto';

export class UpdateBoardJobDto extends PartialType(CreateBoardJobDto) {}
