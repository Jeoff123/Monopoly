export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  const configured = Boolean(process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY);
  return res.status(200).json({
    ok: true,
    service: 'monopoly-3d-server',
    supabaseConfigured: configured,
    timestamp: Date.now()
  });
}
