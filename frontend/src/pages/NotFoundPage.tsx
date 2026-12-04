import { Link } from 'react-router-dom'
import { EmptyState } from '../components/ui'

export default function NotFoundPage() {
  return (
    <EmptyState
      title="Page not found"
      message="This page does not exist."
      action={
        <Link to="/" className="text-sm font-medium text-indigo-600 hover:text-indigo-700">
          Go to the dashboard
        </Link>
      }
    />
  )
}
