export function sharedClient(role, onUpdate, onError, isBusy, onReconnect = null) {
  let token = '', batchId = '', version = -1, snapshot, generation = 0, disconnected = false, consecutiveErrors = 0;
  const headers = () => ({ 'Content-Type': 'application/json', Authorization: `Bearer ${token}` });
  async function request(url, options = {}, timeoutMs = 95000) {
    const response = await fetch(url, { ...options, headers: headers(), signal: AbortSignal.timeout(timeoutMs) });
    const value = await response.json();
    if (!response.ok) throw Object.assign(new Error(value.error), { status: response.status, envelope: value });
    return value;
  }
  const accept = value => { if (batchId !== value.batchId) generation++; batchId = value.batchId; version = value.version; snapshot = value.state; return value; };
  const basis = s => JSON.stringify([s.competition.instanceId, s.revision, s.planStale, s.currentPlan?.version, s.documents.version,
    s.documents.review, s.cooperation.proposal?.reference, s.cooperation.operations?.reference, s.finance.invoice?.reference,
    role === 'C' ? [s.documents.fields, s.documents.draft] : role === 'B' ? s.cooperation.proposalDraft : role === 'D' ? s.execution : [s.approvals, s.cooperation.commercialReview, s.finance.actualApproval]]);
  async function reconnect() {
    const value = await request(`/api/session?role=${role}`, {}, 10000);
    token = value.token;
    return value;
  }
  let pollTimer = null, pollInFlight = false;
  function startPolling() {
    if (pollTimer) return;
    pollTimer = setInterval(async () => {
      if (pollInFlight || isBusy()) return;
      pollInFlight = true;
      const started = generation;
      try {
        if (!token) {
          const next = await reconnect();
          disconnected = false;
          consecutiveErrors = 0;
          onUpdate(accept(next));
          onReconnect?.();
          return;
        }
        let next;
        try { next = await request('/api/state', {}, 4000); }
        catch (error) {
          if (error.status !== 401) throw error;
          next = await reconnect();
          const stateChanged = next.batchId !== batchId || next.version > version;
          disconnected = false;
          consecutiveErrors = 0;
          const accepted = accept(next);
          if (stateChanged) onUpdate(accepted);
          onReconnect?.();
          return;
        }
        consecutiveErrors = 0;
        if (disconnected) { disconnected = false; onReconnect?.(); }
        if (isBusy() || started !== generation || (next.batchId === batchId && next.version <= version)) return;
        onUpdate(accept(next));
      }
      catch (error) {
        consecutiveErrors++;
        if (!token || disconnected || consecutiveErrors >= 2) {
          disconnected = true;
          onError(error);
        }
      } finally {
        pollInFlight = false;
      }
    }, 750);
    pollTimer.unref?.();
  }
  return {
    async connect() {
      startPolling();
      try {
        const value = await reconnect();
        disconnected = false;
        consecutiveErrors = 0;
        accept(value);
        return value;
      } catch (error) {
        disconnected = true;
        throw error;
      }
    },
    stop() {
      if (pollTimer) { clearInterval(pollTimer); pollTimer = null; }
    },
    async submit(action) {
      if (!token) throw new Error('共享台账尚未连接，未提交业务');
      try {
        let latest;
        try { latest = await request('/api/state'); }
        catch (error) {
          if (error.status !== 401) throw error;
          latest = await reconnect();
          onReconnect?.();
        }
        if (latest.batchId !== batchId || latest.version !== version) {
          if (basis(snapshot) !== basis(latest.state)) throw Object.assign(new Error('上游业务依据已更新，请按当前版本重新核验'), { status: 409, envelope: latest });
          accept(latest);
        }
        try {
          return accept(await request('/api/action', { method: 'POST', body: JSON.stringify({ batchId, version, action }) }));
        } catch (error) {
          if (error.status !== 401) throw error;
          const refreshed = await reconnect();
          onReconnect?.();
          if (refreshed.batchId !== batchId || refreshed.version !== version) {
            if (basis(snapshot) !== basis(refreshed.state)) throw Object.assign(new Error('服务重连后发现上游依据已更新，请核对当前版本后重新提交'), { status: 409, envelope: refreshed });
            accept(refreshed);
          }
          return accept(await request('/api/action', { method: 'POST', body: JSON.stringify({ batchId, version, action }) }));
        }
      }
      catch (error) { if (error.envelope?.state) accept(error.envelope); throw error; }
    },
    async restoreStandard() {
      if (!token) throw new Error('共享台账尚未连接，未恢复状态');
      const restore = () => request('/api/restore-standard', { method: 'POST', body: JSON.stringify({ batchId }) });
      try { return accept(await restore()); }
      catch (error) {
        if (error.status !== 401) {
          if (error.envelope?.state) accept(error.envelope);
          throw error;
        }
        const next = await reconnect();
        if (next.batchId !== batchId) {
          accept(next);
          throw Object.assign(new Error('批次已切换，本次未覆盖新批次'), { status: 409, envelope: next });
        }
        onReconnect?.();
        try { return accept(await restore()); }
        catch (retryError) { if (retryError.envelope?.state) accept(retryError.envelope); throw retryError; }
      }
    },
    async undoRestore() {
      if (!token) throw new Error('共享台账尚未连接，未撤回恢复');
      const undo = () => request('/api/undo-restore', { method: 'POST', body: JSON.stringify({ batchId }) });
      try { return accept(await undo()); }
      catch (error) {
        if (error.status !== 401) {
          if (error.envelope?.state) accept(error.envelope);
          throw error;
        }
        const next = await reconnect();
        if (next.batchId !== batchId) {
          accept(next);
          throw Object.assign(new Error('批次已切换，本次未撤回旧批次恢复'), { status: 409, envelope: next });
        }
        onReconnect?.();
        try { return accept(await undo()); }
        catch (retryError) { if (retryError.envelope?.state) accept(retryError.envelope); throw retryError; }
      }
    },
    get: async url => {
      try { return await request(url); }
      catch (error) {
        if (error.status !== 401) throw error;
        await reconnect();
        onReconnect?.();
        return request(url);
      }
    },
    async svg(code) {
      let response = await fetch(`/api/barcode?code=${encodeURIComponent(code)}`, { headers: headers() });
      if (response.status === 401) {
        await reconnect();
        onReconnect?.();
        response = await fetch(`/api/barcode?code=${encodeURIComponent(code)}`, { headers: headers() });
      }
      if (!response.ok) throw new Error((await response.json()).error);
      return response.text();
    }
  };
}
