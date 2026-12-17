/** Whether the Review changes slide-over is open: the navbar's button opens it, on any page. */
export function useReviewing() {
  return useState('reviewing', () => false)
}
