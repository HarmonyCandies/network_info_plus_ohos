import assert from 'node:assert/strict';
import fs from 'node:fs';
import { describe, it } from 'node:test';
import { loadPlugin, PLUGIN_ETS } from './load_ohos_plugin.mjs';

class RecordingMethodResult {
  constructor() {
    this.completions = [];
  }

  success(value) {
    this.completions.push({ kind: 'success', value });
  }

  error(code, message, details) {
    this.completions.push({ kind: 'error', code, message, details });
  }

  notImplemented() {
    this.completions.push({ kind: 'notImplemented' });
  }

  get completed() {
    return this.completions.length > 0;
  }

  get last() {
    return this.completions[this.completions.length - 1];
  }
}

function businessError(code, message) {
  const err = new Error(message);
  err.code = code;
  return err;
}

function linkedWifi(overrides = {}) {
  return {
    ssid: 'TestNet',
    bssid: 'aa:bb:cc:dd:ee:ff',
    ipAddress: 0xc0a80101,
    ...overrides,
  };
}

async function invoke(plugin, method, result, { timeoutMs = 1000 } = {}) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(
      () => reject(new Error(`onMethodCall hung for ${method}`)),
      timeoutMs,
    );
  });
  try {
    await Promise.race([plugin.onMethodCall({ method }, result), timeout]);
  } finally {
    clearTimeout(timer);
  }
}

function assertCompletedNull(result) {
  assert.equal(result.completed, true, 'MethodResult must complete');
  assert.equal(result.completions.length, 1, 'MethodResult must complete exactly once');
  assert.equal(result.last.kind, 'success');
  assert.equal(result.last.value, null);
}

describe('NetworkInfoPlusOhosPlugin.onMethodCall', () => {
  it('completes with success(null) when isWifiActive throws (never hangs)', async () => {
    const plugin = loadPlugin({
      isWifiActive() {
        throw businessError(201, 'Permission denied');
      },
    });
    const result = new RecordingMethodResult();
    await invoke(plugin, 'wifiName', result);
    assertCompletedNull(result);
  });

  it('completes with success(null) when getLinkedInfo throws (never hangs)', async () => {
    const plugin = loadPlugin({
      isWifiActive() {
        return true;
      },
      async getLinkedInfo() {
        throw businessError(2501000, 'STA not linked');
      },
    });
    const result = new RecordingMethodResult();
    await invoke(plugin, 'wifiBSSID', result);
    assertCompletedNull(result);
  });

  it('completes with success(null) when getLinkedInfo rejects', async () => {
    const plugin = loadPlugin({
      isWifiActive() {
        return true;
      },
      getLinkedInfo() {
        return Promise.reject(businessError(801, 'capability not supported'));
      },
    });
    const result = new RecordingMethodResult();
    await invoke(plugin, 'wifiIPAddress', result);
    assertCompletedNull(result);
  });

  it('completes with success(null) when getIpInfo throws', async () => {
    const plugin = loadPlugin({
      isWifiActive() {
        return true;
      },
      async getLinkedInfo() {
        return linkedWifi();
      },
      async getIpInfo() {
        throw businessError(2501001, 'wifi off race');
      },
    });
    const result = new RecordingMethodResult();
    await invoke(plugin, 'wifiIPAddress', result);
    assertCompletedNull(result);
  });

  it('completes with success(null) when getIpv6Info throws', async () => {
    const plugin = loadPlugin({
      isWifiActive() {
        return true;
      },
      async getLinkedInfo() {
        return linkedWifi();
      },
      async getIpv6Info() {
        throw businessError(2501000, 'ipv6 unavailable');
      },
    });
    const result = new RecordingMethodResult();
    await invoke(plugin, 'wifiIPv6Address', result);
    assertCompletedNull(result);
  });

  it('keeps isWifiActive() == false → success(null)', async () => {
    const plugin = loadPlugin({
      isWifiActive() {
        return false;
      },
      getLinkedInfo() {
        throw new Error('getLinkedInfo must not be called when Wi-Fi is inactive');
      },
    });
    const result = new RecordingMethodResult();
    await invoke(plugin, 'wifiName', result);
    assertCompletedNull(result);
  });

  it('keeps existing wifiName / wifiBSSID success payloads', async () => {
    const wifiInfo = linkedWifi();
    const plugin = loadPlugin({
      isWifiActive() {
        return true;
      },
      async getLinkedInfo() {
        return wifiInfo;
      },
    });

    const name = new RecordingMethodResult();
    await invoke(plugin, 'wifiName', name);
    assert.equal(name.last.kind, 'success');
    assert.equal(name.last.value, 'TestNet');

    const bssid = new RecordingMethodResult();
    await invoke(plugin, 'wifiBSSID', bssid);
    assert.equal(bssid.last.kind, 'success');
    assert.equal(bssid.last.value, 'aa:bb:cc:dd:ee:ff');
  });

  it('keeps existing wifiIPAddress payload and wifiNumberToIp endianness', async () => {
    const ipAddress = 0xc0a80101; // big-endian 192.168.1.1 as reported by OHOS
    const plugin = loadPlugin({
      isWifiActive() {
        return true;
      },
      async getLinkedInfo() {
        return linkedWifi({ ipAddress });
      },
      async getIpInfo() {
        return { ipAddress, netmask: 0xffffff00, gateway: 0xc0a80101 };
      },
    });
    const result = new RecordingMethodResult();
    await invoke(plugin, 'wifiIPAddress', result);
    assert.equal(result.last.kind, 'success');
    assert.equal(result.last.value, '192.168.1.1');
  });

  it('production ETS wraps onMethodCall in try/catch and completes MethodResult', () => {
    const src = fs.readFileSync(PLUGIN_ETS, 'utf8');
    assert.match(
      src,
      /async onMethodCall[\s\S]*try\s*\{[\s\S]*isWifiActive\([\s\S]*catch/,
    );
    assert.match(src, /catch[\s\S]*result\.success\(null\)/);
  });
});
