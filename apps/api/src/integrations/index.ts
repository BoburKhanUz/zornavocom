/**
 * Provayderlar uchun ommaviy API (batafsil: docs/INTEGRATIONS.md).
 *   constructor(private readonly integrations: IntegrationConfigService) {}
 *   const { email, password } = await this.integrations.get('sms.eskiz');
 */
export {
  IntegrationConfigService,
  requireIntegrationFields,
  INTEGRATIONS_INVALIDATE_CHANNEL,
} from './integration-config.service';
export {
  IntegrationConfigResolver,
  vaultAad,
  type ResolverDeps,
  type VaultRow,
} from './integration-config.core';
export { IntegrationsModule } from './integrations.module';
