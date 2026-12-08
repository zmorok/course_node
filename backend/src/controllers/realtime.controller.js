export function createRealtimeController(service) {
  return {
    stream(request, response) {
      service.subscribe({
        userId: request.user.id,
        role: request.user.role,
        sessionId: request.user.sessionId ?? null,
        response,
      });
    },
  };
}
