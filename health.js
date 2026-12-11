export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  const url = (process.env.SUPABASE_URL || '').trim().replace(/^['"]+|['"]+$/g, '');
  let serviceKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim().replace(/^['"]+|['"]+$/g, '');
  if (serviceKey.startsWith('EyJ')) serviceKey = 'e' + serviceKey.slice(1);
  let anonKey = (
    process.env.SUPABASE_ANON_KEY ||
    process.env.SUPABASE_PUBLISHABLE_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
    ''
  ).trim().replace(/^['"]+|['"]+$/g, '');
  if (anonKey.startsWith('EyJ')) anonKey = 'e' + anonKey.slice(1);
  const validUrl = /^https?:\/\/.+/i.test(url);
  const configured = Boolean(validUrl && (serviceKey || anonKey));
  const isVercelServerless = Boolean(process.env.VERCEL);
  return res.status(200).json({
    ok: true,
    service: 'monopoly-3d-server',
    supabaseConfigured: configured,
    localRealtimeAvailable: !isVercelServerless,
    supabaseUrl: configured ? url : null,
    supabaseAnonKey: configured ? (anonKey || null) : null,
    ...(url && !validUrl ? { configWarning: 'SUPABASE_URL must start with https://' } : {}),
    timestamp: Date.now()
  });
}
