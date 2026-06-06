import { OpenAPIRegistry, OpenApiGeneratorV31 } from '@asteasolutions/zod-to-openapi';

const registry = new OpenAPIRegistry();
registry.registerComponent('securitySchemes', 'BearerAuth', {
  type: 'http',
  scheme: 'bearer',
  description: 'Per-session API key (or master key).',
});

const registered: Array<(reg: OpenAPIRegistry) => void> = [];

/** Register paths/schemas at boot. Each route file contributes its share. */
export function registerOpenApi(fn: (reg: OpenAPIRegistry) => void): void {
  registered.push(fn);
}

export function buildOpenApi(): Record<string, unknown> {
  for (const fn of registered) {
    try {
      fn(registry);
    } catch {
      // tolerate dup registrations on hot reload
    }
  }
  registered.length = 0;
  const generator = new OpenApiGeneratorV31(registry.definitions);
  return generator.generateDocument({
    openapi: '3.1.0',
    info: { title: 'wapi', version: '0.2.0', description: 'WhatsApp unofficial API' },
    servers: [{ url: '/' }],
    security: [{ BearerAuth: [] }],
  }) as unknown as Record<string, unknown>;
}

export function getRegistry(): OpenAPIRegistry {
  return registry;
}
