import { Module } from '@nestjs/common';
import { ReportesController } from './reportes.controller';
import { ReportesService } from './reportes.service';
import { LotesModule } from '../lotes/lotes.module';

@Module({
  imports: [LotesModule],
  controllers: [ReportesController],
  providers: [ReportesService],
})
export class ReportesModule {}
