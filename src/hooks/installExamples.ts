import { exampleCollection, exampleEnvironment, exampleFlow } from '../core/examples';
import { useCollectionStore } from '../store/useCollectionStore';
import { useEnvStore } from '../store/useEnvStore';
import { useFlowStore } from '../store/useFlowStore';
import { useStressStore } from '../store/useStressStore';

/** Crea (o actualiza) la colección, el entorno y el flujo de ejemplo. Reinstalar no duplica: los ids son fijos. */
export function installExamples() {
  useCollectionStore.getState().upsertCollection(exampleCollection());
  const env = useEnvStore.getState();
  // Si ya existe se respeta: podría tener la clave de OpenWeather del usuario.
  if (!env.environments.some((e) => e.id === 'example-environment')) env.save(exampleEnvironment());
  env.setActive('example-environment');
  useFlowStore.getState().save(exampleFlow());
}

/** Ejemplo del tutorial de estrés: el setup obtiene {{user_id}} y la carga, suave (Smoke), va contra una API pública. */
export function prepareStressExample() {
  installExamples();
  useStressStore.getState().update({
    requestId: 'example-post-author',
    setupId: 'example-post',
    profile: 'smoke',
    vus: 3,
    durationSecs: 15,
    rampUpSecs: 5,
    thresholds: [
      { metric: 'latency', percent: 95, max: 1500 },
      { metric: 'errorRate', percent: 95, max: 0.05 },
    ],
    abortOnFail: true,
  });
}
