import { createBrowserRouter, Link, useRouteError } from 'react-router'
import { buttonClass, Button, Notice } from '../ui/controls.tsx'
import { Layout } from './Layout.tsx'
import { RequireRole } from './RequireRole.tsx'

function PageError() {
  console.error(useRouteError())
  return (
    <Notice wholePage title="This page has a problem" action={<Button onClick={() => window.location.reload()}>Reload the page</Button>}>
      Please reload it. If that does not help, try again in a few minutes.
    </Notice>
  )
}

const NotFound = () => (
  <Notice wholePage title="Page not found" action={<Link to="/" className={buttonClass()}>Go to the home page</Link>} />
)

/** Each page is its own file, downloaded when first visited. */
export const router = createBrowserRouter([
  {
    element: <Layout />,
    HydrateFallback: () => null,
    children: [
      {
        errorElement: <PageError />,
        children: [
          { index: true, lazy: () => import('../search/HomePage.tsx') },
          { path: 'hotels', lazy: () => import('../search/SearchPage.tsx') },
          { path: 'hotels/:id', lazy: () => import('../hotel/HotelPage.tsx') },
          { path: 'flash-sales', lazy: () => import('../flash/SalesPage.tsx') },
          { path: 'flash-sales/:id', lazy: () => import('../flash/SalePage.tsx') },
          { path: 'sign-in', lazy: () => import('../session/LoginPage.tsx') },
          { path: 'register', lazy: () => import('../session/RegisterPage.tsx') },
          {
            element: <RequireRole roles={['CUSTOMER', 'HOTEL_MANAGER', 'ADMIN']} />,
            children: [{ path: 'account', lazy: () => import('../account/AccountPage.tsx') }],
          },
          {
            element: <RequireRole roles={['CUSTOMER']} />,
            children: [
              { path: 'hotels/:id/rooms/:roomId/book', lazy: () => import('../booking/BookPage.tsx') },
              { path: 'my-bookings', lazy: () => import('../trips/TripsPage.tsx') },
              { path: 'my-bookings/:id', lazy: () => import('../trips/TripPage.tsx') },
              { path: 'points', lazy: () => import('../points/PointsPage.tsx') },
            ],
          },
          {
            element: <RequireRole roles={['HOTEL_MANAGER', 'ADMIN']} />,
            children: [
              { path: 'manage', lazy: () => import('../manage/HotelsPage.tsx') },
              { path: 'manage/hotels/new', lazy: () => import('../manage/NewHotelPage.tsx') },
              { path: 'manage/hotels/:id', lazy: () => import('../manage/BookingsPage.tsx') },
              { path: 'manage/hotels/:id/calendar', lazy: () => import('../manage/CalendarPage.tsx') },
              { path: 'manage/hotels/:id/flash-sales', lazy: () => import('../manage/SalesPage.tsx') },
              { path: 'manage/hotels/:id/flash-sales/new', lazy: () => import('../manage/NewSalePage.tsx') },
              { path: 'manage/hotels/:id/reviews', lazy: () => import('../manage/ReviewsPage.tsx') },
              { path: 'manage/hotels/:id/rooms', lazy: () => import('../manage/RoomsPage.tsx') },
              { path: 'manage/hotels/:id/details', lazy: () => import('../manage/DetailsPage.tsx') },
            ],
          },
          {
            element: <RequireRole roles={['ADMIN']} />,
            children: [
              { path: 'admin', lazy: () => import('../admin/DashboardPage.tsx') },
              { path: 'admin/points', lazy: () => import('../admin/PointsPage.tsx') },
            ],
          },
          { path: '*', element: <NotFound /> },
        ],
      },
    ],
  },
])
