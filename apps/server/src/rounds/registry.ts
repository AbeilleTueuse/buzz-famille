import { createPassTheBomb } from './plugins/pass-the-bomb.js';
import { createHighStakes } from './plugins/high-stakes.js';
import { stopTheClock } from './plugins/stop-the-clock.js';
import type { RoundDefinition, RoundTypeId } from '@buzz/shared';
import { classicRoundPlugin } from './plugins/classic.js';
import { createFinalCountdownRoundPlugin } from './plugins/final-countdown.js';
import { createPieFightRoundPlugin } from './plugins/pie-fight.js';
import { pointBuilderRoundPlugin } from './plugins/point-builder.js';
import { pointStealerRoundPlugin } from './plugins/point-stealer.js';
import { speedBuzzerRoundPlugin } from './plugins/speed-buzzer.js';
import type { RoundPlugin } from './types.js';

export class RoundRegistry {
  private readonly plugins = new Map<RoundTypeId, RoundPlugin>();

  register(plugin: RoundPlugin): void {
    const id = plugin.definition.id;
    if (this.plugins.has(id)) {
      throw new Error(`La manche "${id}" est déjà enregistrée dans le RoundRegistry.`);
    }
    this.plugins.set(id, plugin);
  }

  get(id: RoundTypeId): RoundPlugin | undefined {
    return this.plugins.get(id);
  }

  has(id: RoundTypeId): boolean {
    return this.plugins.has(id);
  }

  listDefinitions(): RoundDefinition[] {
    return Array.from(this.plugins.values(), (plugin) => plugin.definition);
  }

  listIds(): RoundTypeId[] {
    return Array.from(this.plugins.keys());
  }
}

export function createDefaultRoundRegistry(): RoundRegistry {
  const registry = new RoundRegistry();
  registry.register(pointBuilderRoundPlugin);
  registry.register(createPieFightRoundPlugin());
  registry.register(speedBuzzerRoundPlugin);
  registry.register(pointStealerRoundPlugin);
  registry.register(stopTheClock);
  registry.register(createPassTheBomb());
  registry.register(createHighStakes());
  registry.register(classicRoundPlugin);
  registry.register(createFinalCountdownRoundPlugin());
  return registry;
}
