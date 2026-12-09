import express from 'express'

const app = express()
const PORT = process.env.PORT || 3002

const N8N_API_URL = process.env.N8N_API_URL || 'https://dodgeqtr.app.n8n.cloud'
const N8N_API_KEY = process.env.N8N_API_KEY

app.use(express.json())

app.get('/health', (_req, res) => {
  res.json({ status: 'ok', service: 'n8n-service' })
})

// GET /api/workflows — سحب workflows من n8n API
app.get('/api/workflows', async (_req, res) => {
  if (!N8N_API_KEY) {
    return res.status(503).json({ error: 'n8n API key not configured' })
  }
  try {
    const response = await fetch(`${N8N_API_URL}/api/v1/workflows?limit=50`, {
      headers: { 'X-N8N-API-KEY': N8N_API_KEY },
      signal: AbortSignal.timeout(10000),
    })
    if (!response.ok) {
      return res.status(response.status).json({ error: `n8n API returned HTTP ${response.status}` })
    }
    const data = await response.json()
    res.status(200).json(data)
  } catch (err: any) {
    res.status(502).json({ error: 'Unable to fetch n8n workflows' })
  }
})

app.post('/api/workflows', async (req, res) => {
  if (!N8N_API_KEY) {
    return res.status(400).json({ error: 'n8n API key not configured' })
  }
  try {
    const response = await fetch(`${N8N_API_URL}/api/v1/workflows`, {
      method: 'POST',
      headers: {
        'X-N8N-API-KEY': N8N_API_KEY,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(req.body),
    })
    if (!response.ok) {
      return res.status(response.status).json({ error: `n8n API returned HTTP ${response.status}` })
    }
    const data = await response.json()
    res.status(response.status).json(data)
  } catch (err: any) {
    res.status(502).json({ error: 'Unable to create n8n workflow' })
  }
})

app.post('/webhooks/:trigger', (req, res) => {
  console.log(`Webhook received: ${req.params.trigger}`)
  res.json({ received: true })
})

// No execution is fabricated: configure a real n8n trigger before enabling this route.
app.post('/api/workflows/:id/execute', (_req, res) => {
  res.status(501).json({ executed: false, error: 'Workflow execution is not configured; call a real n8n webhook or trigger API.' })
})

export default app

// Avoid opening a network listener when imported by the test runner.
if (process.env.NODE_ENV !== 'test') {
  app.listen(PORT, () => {
    console.log(`n8n Service running on port ${PORT}`)
  })
}
