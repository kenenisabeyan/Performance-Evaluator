export async function getServerSession() {
  return globalThis.__TEST_SESSION__ ?? null;
}

export default function NextAuth(options) {
  return async function handler() {
    return { options };
  };
}
