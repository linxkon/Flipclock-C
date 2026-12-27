import { estimate } from './estimate.js'
self.onmessage = ({ data }) => {
  const result = estimate(data)
  self.postMessage(result, [result.data.buffer])
}
