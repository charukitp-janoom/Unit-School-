class RoundAnswerChecks {
  constructor() {
    this.pending = new Set();
    this.failed = [];
  }

  add(check) {
    const task = Promise.resolve().then(check).catch(() => {
      this.failed.push(check);
    }).finally(() => this.pending.delete(task));
    this.pending.add(task);
  }

  async waitForSlot() {
    if (this.pending.size >= 2) await Promise.race(this.pending);
  }

  async finish() {
    await Promise.all(this.pending);
    while (this.failed.length) {
      if (!confirm('ยังมีคำตอบที่ตรวจไม่สำเร็จ ลองตรวจอีกครั้งไหม? หากยกเลิก รอบนี้จะไม่บันทึกคะแนน')) return false;
      for (const check of this.failed.splice(0)) {
        this.add(check);
        await this.waitForSlot();
      }
      await Promise.all(this.pending);
    }
    return true;
  }
}
