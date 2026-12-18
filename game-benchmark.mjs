export function createBenchmark(mode) {
  let opened = null;
  const answers = [];
  let failed = 0;
  let tapTime = null;
  const panel = document.createElement('details');
  Object.assign(panel.style, {
    position: 'fixed', top: 'max(4px, env(safe-area-inset-top))', right: '4px',
    zIndex: 100000, background: '#18251b', color: 'white', borderRadius: '8px',
    padding: '5px 9px', font: '14px system-ui', maxWidth: '92vw'
  });
  const title = document.createElement('summary');
  title.textContent = '⏱ ทดสอบความเร็ว';
  const output = document.createElement('textarea');
  output.readOnly = true;
  output.rows = 5;
  output.setAttribute('aria-label', 'ผลทดสอบเวลา');
  output.style.cssText = 'display:block;width:min(75vw,320px);font:14px system-ui';
  const copy = document.createElement('button');
  copy.textContent = 'คัดลอกผล';
  copy.onclick = async () => {
    try {
      await navigator.clipboard.writeText(output.value);
      copy.textContent = 'คัดลอกแล้ว';
    } catch {
      output.focus();
      output.select();
      output.setSelectionRange(0, output.value.length);
      copy.textContent = 'แตะข้อความค้างเพื่อคัดลอก';
    }
  };
  panel.append(title, output, copy);
  document.body.append(panel);
  function render() {
    output.value = [mode + ' · ทดสอบบนเครื่อง',
      'เปิดหน้าเกมจนพร้อมเล่น: ' + (opened === null ? 'กำลังโหลด' : opened + ' ms'),
      'กดตอบจนตรวจเสร็จ (ms): ' + (answers.join(', ') || 'ยังไม่มี'),
      'ตรวจคำตอบล้มเหลว: ' + failed].join('\n');
  }
  render();
  return {
    ready() {
      requestAnimationFrame(() => {
        opened = Math.round(performance.now());
        render();
      });
    },
    answerStarted() { tapTime = performance.now(); },
    async request(method, params, send) {
      if (method === 'GET' && ['get_config', 'get_game_questions'].includes(params.action)) return send();
      if (method === 'POST' && params.action === 'get_game_hint') return send();
      if (method !== 'POST' || params.action !== 'check_game_answer') {
        throw new Error('คำสั่งนี้ปิดในโหมดทดสอบ');
      }
      const start = tapTime ?? performance.now();
      tapTime = null;
      try {
        const result = await send();
        if (result.status === 'ok') answers.push(Math.round(performance.now() - start));
        else failed++;
        return result;
      } catch (error) {
        failed++;
        throw error;
      } finally {
        render();
      }
    }
  };
}
