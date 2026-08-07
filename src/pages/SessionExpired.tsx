/**
 * SessionExpired page — shown when the BFF returns a second consecutive 401
 * after the silent refresh attempt has also failed.
 *
 * Provides a clear message and a link back to login.
 */

export function SessionExpiredPage() {
  return (
    <main
      style={{
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        minHeight: '100vh',
        fontFamily: 'system-ui, sans-serif',
        textAlign: 'center',
        padding: '2rem',
      }}
    >
      <div
        style={{
          maxWidth: '480px',
          width: '100%',
          padding: '2rem',
          border: '1px solid #fde68a',
          borderRadius: '8px',
          background: '#fffbeb',
        }}
      >
        <h1
          style={{ fontSize: '1.5rem', color: '#92400e', marginBottom: '0.5rem' }}
        >
          Session Expired
        </h1>
        <p style={{ color: '#78350f', marginBottom: '2rem' }}>
          Your session has expired or is no longer valid. Please sign in again to
          continue.
        </p>

        <a
          href="/login"
          style={{
            display: 'inline-block',
            padding: '0.75rem 1.5rem',
            background: '#4285F4',
            color: '#fff',
            textDecoration: 'none',
            borderRadius: '4px',
          }}
        >
          Sign in again
        </a>
      </div>
    </main>
  )
}
