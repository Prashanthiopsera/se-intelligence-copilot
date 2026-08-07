import express, { Express } from 'express';
import { getPool, Queryable } from './db/pool';
import { PostgresAuditService, AuditService } from './services/audit.service';
import { PostgresEngagementRepository, EngagementRepository } from './repositories/engagement.repository';
import { PostgresFollowUpRepository, FollowUpRepository } from './repositories/followup.repository';
import { HttpAiOrchestrationClient, AiOrchestrationClient } from './services/ai-orchestration.client';
import { FollowUpService } from './services/followup.service';
import { FollowUpController } from './controllers/followup.controller';
import { createFollowUpsRouter } from './routes/followups';
import { errorHandler } from './middleware/error.middleware';

export interface AppDependencies {
  db?: Queryable;
  auditService?: AuditService;
  engagementRepository?: EngagementRepository;
  followUpRepository?: FollowUpRepository;
  aiOrchestrationClient?: AiOrchestrationClient;
}

/**
 * Builds the Express application and wires the v1 API router. Accepts
 * injectable dependencies so integration tests can substitute in-memory
 * or mocked implementations without a live database or AI service
 * (DI/testability policy).
 */
export function createApp(deps: AppDependencies = {}): Express {
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  const db = deps.db ?? getPool();
  const auditService = deps.auditService ?? new PostgresAuditService(db);
  const engagementRepository = deps.engagementRepository ?? new PostgresEngagementRepository(db);
  const followUpRepository = deps.followUpRepository ?? new PostgresFollowUpRepository(db);
  const aiOrchestrationClient = deps.aiOrchestrationClient ?? new HttpAiOrchestrationClient();

  const followUpService = new FollowUpService(aiOrchestrationClient, followUpRepository, auditService);
  const followUpController = new FollowUpController(followUpService);

  const v1Router = express.Router();
  v1Router.use('/followups', createFollowUpsRouter(followUpController, engagementRepository, auditService));

  app.use('/api/v1', v1Router);

  app.get('/health', (_req, res) => {
    res.status(200).json({ status: 'ok' });
  });

  app.use(errorHandler());

  return app;
}
