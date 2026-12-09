import { useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef } from 'react'
import { useToast } from '../components/ui'
import { API_URL } from '../lib/api'
import { keysFor, parseEvent, setLiveStatus, toastFor } from '../lib/live'

/** Opens one EventSource for this tab and keeps every query in step with the server. */
export function useLiveUpdates() {
  const qc = useQueryClient()
  const toast = useToast()
  const toastRef = useRef(toast)          // the toast API is a new object each render; the stream must not reopen
  useEffect(() => {
    toastRef.current = toast
  }, [toast])

  useEffect(() => {
    const source = new EventSource(`${API_URL}/api/live/stream`)
    let wasDown = false
    setLiveStatus('connecting')

    source.onopen = () => {
      setLiveStatus('live')
      if (wasDown) void qc.invalidateQueries()      // events may have been missed while the stream was down
      wasDown = false
    }
    source.onerror = () => {
      wasDown = true
      setLiveStatus(source.readyState === EventSource.CLOSED ? 'offline' : 'connecting')
    }
    source.onmessage = (msg) => {
      const ev = parseEvent(msg.data)
      if (!ev || ev.type === 'hello') return
      const keys = keysFor(ev)
      if (keys === null) void qc.invalidateQueries()
      else for (const key of keys) void qc.invalidateQueries({ queryKey: [...key] })
      const text = toastFor(ev)
      if (text) toastRef.current.success(text)
    }
    return () => {
      source.close()
      setLiveStatus('offline')
    }
  }, [qc])
}
