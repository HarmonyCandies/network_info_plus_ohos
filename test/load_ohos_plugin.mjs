import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const PLUGIN_ETS = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../ohos/src/main/ets/components/plugin/NetworkInfoPlusOhosPlugin.ets',
);

/**
 * Strip ArkTS syntax from the production plugin so Node can instantiate it
 * with a stubbed @ohos.wifiManager. This runs the real onMethodCall body.
 */
export function transpilePluginEts(src) {
  src = src.replace(/^import[\s\S]*?from\s+'[^']+';\s*/gm, '');
  src = src.replace(
    'export default class NetworkInfoPlusOhosPlugin implements FlutterPlugin, MethodCallHandler',
    'class NetworkInfoPlusOhosPlugin',
  );
  src = src.replace(/\bprivate /g, '');
  src = src.replace(/ as FixedIpv6Info/g, '');
  src = src.replace(/: MethodChannel \| null/g, '');
  src = src.replace(/: FlutterPluginBinding/g, '');
  src = src.replace(/: MethodCall/g, '');
  src = src.replace(/: MethodResult/g, '');
  src = src.replace(/: Promise<void>/g, '');
  src = src.replace(/: wifiManager\.Ipv6Info/g, '');
  src = src.replace(/: number/g, '');
  src = src.replace(/: string/g, '');
  src = src.replace(/: void/g, '');
  src = src.replace(/\ninterface FixedIpv6Info[\s\S]*$/, '\n');
  return src;
}

export function loadPlugin(wifiManager) {
  const ets = fs.readFileSync(PLUGIN_ETS, 'utf8');
  const js = transpilePluginEts(ets);
  const context = { wifiManager, console };
  vm.runInNewContext(`${js}\nthis.Plugin = NetworkInfoPlusOhosPlugin;`, context);
  if (typeof context.Plugin !== 'function') {
    throw new Error('Failed to load NetworkInfoPlusOhosPlugin from ETS source');
  }
  return new context.Plugin();
}

export { PLUGIN_ETS };
