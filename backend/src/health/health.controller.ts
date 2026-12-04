import { Controller, Get, HttpStatus, Logger, Res } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import type { Response } from 'express';
import { DataSource } from 'typeorm';

// Health check (спека «Health check», план 2.8, D8): контракт пробника —
// { status, timestamp } в ОБЕИХ ветках (200 и 503), не паспорт ошибок:
// требование явно задаёт «статус, отличный от ok» при недоступной базе,
// а это поле тела ответа. Поэтому 503 ставим через res.status(), не через
// ServiceUnavailableException — иначе глобальный фильтр заменил бы тело
// паспортом и поля status в ответе не осталось бы.

export interface HealthCheckResult {
  status: 'ok' | 'unavailable';
  timestamp: string;
}

@Controller('health')
export class HealthController {
  private readonly logger = new Logger(HealthController.name);

  // DataSource — токен по умолчанию для дефолтного подключения (@nestjs/typeorm:
  // getDataSourceToken() → класс DataSource), TypeOrmCoreModule глобальный
  // (typeorm-core.module.js:199 Global()), forFeature в HealthModule не нужен.
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  @Get()
  async check(
    @Res({ passthrough: true }) res: Response,
  ): Promise<HealthCheckResult> {
    // timestamp фиксируется ДО проверки: он описывает момент запроса,
    // а не момент завершения (медленного) обращения к базе.
    const timestamp = new Date().toISOString();
    try {
      // Реальная проверка подключения, а не флага: SELECT 1 проходит по тому
      // же соединению пула, которым пользуется приложение (typeorm 1.1.3:
      // DataSource.query<T>(query, parameters?) — сверено по .d.ts). Если база
      // упала после старта, пул жив «на флажке», но запрос отвергается —
      // поэтому ловим ошибку запроса, а не только !isInitialized.
      await this.dataSource.query('SELECT 1');
      return { status: 'ok', timestamp };
    } catch (error) {
      // Причина 503 — только в лог (паспорт «Единый формат ошибок» клиенту
      // тут не про поле, а конвенция «не отдаём внутренних подробностей» — та же).
      this.logger.warn(
        `База недоступна: ${(error as Error)?.message ?? error}`,
      );
      res.status(HttpStatus.SERVICE_UNAVAILABLE);
      return { status: 'unavailable', timestamp };
    }
  }
}
