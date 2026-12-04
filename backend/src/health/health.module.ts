import { Module } from '@nestjs/common';
import { HealthController } from './health.controller.js';

// Фичи-папка по D9 (src/health/). TypeOrmModule сюда не импортируем:
// DataSource отдаёт глобальный TypeOrmCoreModule из forRootAsync в AppModule,
// @InjectDataSource находит его по токену-классу.
@Module({
  controllers: [HealthController],
})
export class HealthModule {}
