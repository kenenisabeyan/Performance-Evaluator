export default function CredentialsProvider(options) {
  return {
    id: 'credentials',
    type: 'credentials',
    ...options,
    options,
  };
}
