import { Routes } from '@angular/router';
import { appGuard } from './core/guards/app.guard';
import { authGuard } from './core/guards/auth.guard';
import { guestGuard } from './core/guards/guest.guard';
import { FormElementsComponent } from './pages/forms/form-elements/form-elements.component';
import { BasicTablesComponent } from './pages/tables/basic-tables/basic-tables.component';
import { BlankComponent } from './pages/blank/blank.component';
import { NotFoundComponent } from './pages/other-page/not-found/not-found.component';
import { AppLayoutComponent } from './shared/layout/app-layout/app-layout.component';
import { InvoicesComponent } from './pages/invoices/invoices.component';
import { LineChartComponent } from './pages/charts/line-chart/line-chart.component';
import { BarChartComponent } from './pages/charts/bar-chart/bar-chart.component';
import { AlertsComponent } from './pages/ui-elements/alerts/alerts.component';
import { AvatarElementComponent } from './pages/ui-elements/avatar-element/avatar-element.component';
import { BadgesComponent } from './pages/ui-elements/badges/badges.component';
import { ButtonsComponent } from './pages/ui-elements/buttons/buttons.component';
import { ImagesComponent } from './pages/ui-elements/images/images.component';
import { VideosComponent } from './pages/ui-elements/videos/videos.component';
import { CalenderComponent } from './pages/calender/calender.component';

export const routes: Routes = [
  {
    path:'',
    component:AppLayoutComponent,
    // One line, every child. `authGuard` needs a session; `appGuard` needs a
    // provisioned one, and forwards anyone mid-flow to the screen that finishes
    // it. The TailAdmin demo pages inside keep their eagerness — converting
    // them is a separate pass.
    canActivate:[authGuard, appGuard],
    children:[
      {
        path: '',
        pathMatch: 'full',
        loadChildren: () =>
          import('./features/dashboard/dashboard.routes').then((m) => m.DASHBOARD_ROUTES),
      },
      {
        path:'calendar',
        component:CalenderComponent,
        title:'Calendar | Tono'
      },
      {
        path:'form-elements',
        component:FormElementsComponent,
        title:'Form Elements | Tono'
      },
      {
        path:'basic-tables',
        component:BasicTablesComponent,
        title:'Basic Tables | Tono'
      },
      // Tono's own screens, lazy — the TailAdmin demo pages above are eager.
      {
        path: 'account-settings',
        loadChildren: () =>
          import('./features/account-settings/account-settings.routes').then(
            (m) => m.ACCOUNT_SETTINGS_ROUTES,
          ),
      },
      {
        path: 'branches',
        loadChildren: () =>
          import('./features/branch/branch.routes').then((m) => m.BRANCH_ROUTES),
      },
      {
        path: 'staff',
        loadChildren: () =>
          import('./features/staff/staff.routes').then((m) => m.STAFF_ROUTES),
      },
      {
        path: 'students',
        loadChildren: () =>
          import('./features/student/student.routes').then((m) => m.STUDENT_ROUTES),
      },
      {
        path: 'attendance',
        loadChildren: () =>
          import('./features/attendance/attendance.routes').then((m) => m.ATTENDANCE_ROUTES),
      },
      {
        path: 'payments',
        loadChildren: () =>
          import('./features/payment/payment.routes').then((m) => m.PAYMENT_ROUTES),
      },
      {
        path: 'price-list',
        loadChildren: () =>
          import('./features/payment/price-list.routes').then((m) => m.PRICE_LIST_ROUTES),
      },
      {
        path:'blank',
        component:BlankComponent,
        title:'Blank | Tono'
      },
      // support tickets
      {
        path:'invoice',
        component:InvoicesComponent,
        title:'Invoice Details | Tono'
      },
      {
        path:'line-chart',
        component:LineChartComponent,
        title:'Line Chart | Tono'
      },
      {
        path:'bar-chart',
        component:BarChartComponent,
        title:'Bar Chart | Tono'
      },
      {
        path:'alerts',
        component:AlertsComponent,
        title:'Alerts | Tono'
      },
      {
        path:'avatars',
        component:AvatarElementComponent,
        title:'Avatars | Tono'
      },
      {
        path:'badge',
        component:BadgesComponent,
        title:'Badges | Tono'
      },
      {
        path:'buttons',
        component:ButtonsComponent,
        title:'Buttons | Tono'
      },
      {
        path:'images',
        component:ImagesComponent,
        title:'Images | Tono'
      },
      {
        path:'videos',
        component:VideosComponent,
        title:'Videos | Tono'
      },
    ]
  },
  // auth pages
  {
    path: 'signin',
    canActivate: [guestGuard],
    loadChildren: () =>
      import('./features/sign-in/sign-in.routes').then((m) => m.SIGN_IN_ROUTES),
  },
  {
    path: 'signup',
    canActivate: [guestGuard],
    loadChildren: () =>
      import('./features/sign-up/sign-up.routes').then((m) => m.SIGN_UP_ROUTES),
  },
  // onboarding: the middle between "account created" and "inside the app"
  {
    path: 'verify-email',
    loadChildren: () =>
      import('./features/onboarding/onboarding.routes').then(
        (m) => m.VERIFY_EMAIL_ROUTES,
      ),
  },
  // where an account gets a credential: the invite link lands on `/` and the
  // `needs_password` state forwards here, so there is no `/accept-invite`
  {
    path: 'set-password',
    loadChildren: () =>
      import('./features/password/password.routes').then((m) => m.SET_PASSWORD_ROUTES),
  },
  {
    path: 'forgot-password',
    loadChildren: () =>
      import('./features/password/password.routes').then((m) => m.FORGOT_PASSWORD_ROUTES),
  },
  {
    path: 'onboarding',
    loadChildren: () =>
      import('./features/onboarding/onboarding.routes').then(
        (m) => m.ONBOARDING_ROUTES,
      ),
  },
  // where a signed-in person waits out a backend they cannot reach
  {
    path: 'unavailable',
    loadChildren: () =>
      import('./features/unavailable/unavailable.routes').then(
        (m) => m.UNAVAILABLE_ROUTES,
      ),
  },
  // error pages
  {
    path:'**',
    component:NotFoundComponent,
    title:'Page not found | Tono'
  },
];
