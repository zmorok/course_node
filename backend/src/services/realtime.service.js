// формирование SSE-сообщения с именем события и JSON-данными
function formatEvent(event, payload = {}) {
  return `event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`;
}

export function createRealtimeService({ heartbeatMs = 25000, maxConnectionsPerUser = 8 } = {}) {
  const clientsByUser = new Map();

  function addClient(userId, client) {
    let set = clientsByUser.get(userId);

    if (!set) {
      set = new Set();
      clientsByUser.set(userId, set);
    }

    while (set.size >= maxConnectionsPerUser) {
      const oldest = set.values().next().value;

      if (!oldest) {
        break;
      }

      sendChunk(oldest, formatEvent('stream.replaced', { reason: 'MAX_CONNECTIONS' }));
      oldest.close();
    }

    set.add(client);
  }

  function removeClient(userId, client) {
    const set = clientsByUser.get(userId);

    if (!set) {
      return;
    }

    set.delete(client);

    if (set.size === 0) {
      clientsByUser.delete(userId);
    }
  }

  function sendChunk(client, chunk) {
    if (client.closed) {
      return false;
    }

    try {
      client.response.write(chunk);

      return true;
    } catch {
      client.close();

      return false;
    }
  }

  const heartbeat =
    heartbeatMs > 0
      ? setInterval(() => {
          for (const set of [...clientsByUser.values()]) {
            for (const client of [...set]) {
              sendChunk(client, ': ping\n\n');
            }
          }
        }, heartbeatMs)
      : null;

  heartbeat?.unref?.();

  return {
    // регистрация нового SSE-подключения авторизованного пользователя
    subscribe({ userId, role, sessionId = null, response }) {
      response.statusCode = 200;
      response.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
      response.setHeader('Cache-Control', 'no-cache, no-store, no-transform');
      response.setHeader('Connection', 'keep-alive');
      response.setHeader('X-Accel-Buffering', 'no');
      response.socket?.setNoDelay?.(true);
      response.flushHeaders?.();

      const client = {
        userId,
        role,
        sessionId,
        response,
        closed: false,
        close() {
          if (this.closed) {
            return;
          }

          this.closed = true;
          removeClient(userId, this);
          response.off?.('close', onClose);
          response.off?.('error', onClose);

          try {
            if (!response.writableEnded) {
              response.end();
            }
          } catch {
            // игнорируем ошибку закрытия уже разорванного сокета
          }
        },
      };

      const onClose = () => client.close();

      response.on?.('close', onClose);
      response.on?.('error', onClose);
      addClient(userId, client);
      sendChunk(client, formatEvent('connected', { ok: true }));

      return () => client.close();
    },

    // отправка события всем активным подключениям конкретного пользователя
    emitToUser(userId, event, payload) {
      if (!userId) {
        return 0;
      }

      const set = clientsByUser.get(userId);

      if (!set?.size) {
        return 0;
      }

      const chunk = formatEvent(event, payload);
      let delivered = 0;

      for (const client of [...set]) {
        if (sendChunk(client, chunk)) {
          delivered += 1;
        }
      }

      return delivered;
    },

    // отправка события списку пользователей без дублирования
    emitToUsers(userIds, event, payload) {
      let delivered = 0;

      for (const userId of new Set((userIds ?? []).filter(Boolean))) {
        delivered += this.emitToUser(userId, event, payload);
      }

      return delivered;
    },

    // отправка события всем подключенным администраторам
    emitToAdmins(event, payload) {
      const chunk = formatEvent(event, payload);
      let delivered = 0;

      for (const set of [...clientsByUser.values()]) {
        for (const client of [...set]) {
          if (client.role === 'ADMIN' && sendChunk(client, chunk)) {
            delivered += 1;
          }
        }
      }

      return delivered;
    },

    // отправка события всем активным пользователям
    emitToAll(event, payload) {
      const chunk = formatEvent(event, payload);
      let delivered = 0;

      for (const set of [...clientsByUser.values()]) {
        for (const client of [...set]) {
          if (sendChunk(client, chunk)) {
            delivered += 1;
          }
        }
      }

      return delivered;
    },

    // мгновенное уведомление об отзыве сессии с закрытием потоков пользователя
    emitSessionRevoked(userId, payload) {
      if (!userId) {
        return 0;
      }

      const set = clientsByUser.get(userId);

      if (!set?.size) {
        return 0;
      }

      const chunk = formatEvent('session.revoked', payload);
      let delivered = 0;

      for (const client of [...set]) {
        if (sendChunk(client, chunk)) {
          delivered += 1;
        }

        client.close();
      }

      return delivered;
    },

    // закрытие SSE-потоков только конкретной завершенной сессии пользователя
    emitSessionRevokedBySession(userId, sessionId, payload) {
      if (!userId || !sessionId) {
        return 0;
      }

      const set = clientsByUser.get(userId);

      if (!set?.size) {
        return 0;
      }

      const chunk = formatEvent('session.revoked', payload);
      let delivered = 0;

      for (const client of [...set]) {
        if (client.sessionId === sessionId) {
          if (sendChunk(client, chunk)) {
            delivered += 1;
          }

          client.close();
        }
      }

      return delivered;
    },

    // закрытие всех активных SSE-соединений при остановке сервера
    closeAll() {
      if (heartbeat) {
        clearInterval(heartbeat);
      }

      for (const set of [...clientsByUser.values()]) {
        for (const client of [...set]) {
          client.close();
        }
      }
    },

    // текущая статистика открытых подключений и уникальных пользователей
    stats() {
      let connections = 0;

      for (const set of clientsByUser.values()) {
        connections += set.size;
      }

      return { connections, users: clientsByUser.size };
    },
  };
}
