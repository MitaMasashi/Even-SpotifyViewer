import { waitForEvenAppBridge } from '@evenrealities/even_hub_sdk';

async function bootstrap() {
  const statusEl = document.getElementById('status');
  try {
    const bridge = await waitForEvenAppBridge();
    const device = await bridge.getDeviceInfo();
    if (statusEl) {
      statusEl.textContent = `Even Hub Bridge 接続完了 (${device?.model ?? 'Unknown'})`;
    }
  } catch (error) {
    if (statusEl) {
      statusEl.textContent = `Bridge 未接続 (ブラウザ単体起動): ${String(error)}`;
    }
  }
}

void bootstrap();
