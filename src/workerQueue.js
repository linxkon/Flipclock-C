// One job per worker at a time. A failed worker is replaced on the next job.
export function workerQueue(WorkerClass, timeout) {
  let worker,
    tail = Promise.resolve()
  function run(input) {
    return new Promise((resolve, reject) => {
      worker ??= new WorkerClass()
      const timer = setTimeout(fail, timeout)
      function finish() {
        clearTimeout(timer)
        worker.onmessage = worker.onerror = worker.onmessageerror = null
      }
      function fail(event) {
        event?.preventDefault?.()
        finish()
        worker.terminate()
        worker = null
        reject(Error('Worker unavailable'))
      }
      worker.onmessage = (event) => {
        finish()
        resolve(event.data)
      }
      worker.onerror = worker.onmessageerror = fail
      try {
        worker.postMessage(input)
      } catch {
        fail()
      }
    })
  }
  return (input) => {
    const result = tail.then(() => run(input))
    tail = result.catch(() => {})
    return result
  }
}
