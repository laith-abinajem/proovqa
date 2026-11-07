// The environment a scan's writes follow: a site whose owner is not verified is treated as live whatever the scan was
// set to, so the checks, flows and API calls that read it send nothing there.
import type { EnvironmentType } from '@proov/core';

/** The environment writes follow: the scan's own, but live when the owner is not verified or test data is held. */
export function writeEnvironment(envType: EnvironmentType, o: { verified: boolean; held: boolean }): EnvironmentType {
  return o.verified && !o.held ? envType : 'production';
}
