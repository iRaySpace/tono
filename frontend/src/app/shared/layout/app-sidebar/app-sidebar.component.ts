import { CommonModule } from '@angular/common';
import { Component, ElementRef, QueryList, ViewChildren, ChangeDetectorRef, inject } from '@angular/core';
import { SessionStore } from '../../../core/auth/session.store';
import { SidebarService } from '../../services/sidebar.service';
import { NavigationEnd, Router, RouterModule } from '@angular/router';
import { SafeHtmlPipe } from '../../pipe/safe-html.pipe';
import { combineLatest, Subscription } from 'rxjs';

type NavItem = {
  /**
   * A stable key for this entry, independent of its position in the array.
   *
   * Submenu state used to be keyed by `$index`, which held while both lists
   * were constant. They are not any more: `Staff` is admin-only and `isAdmin`
   * flips *after* first render, when `GET /me` lands. A key like `'main-4'`
   * does not re-derive when the list in front of it grows, so an open submenu
   * would stay open against whatever item slid into that slot — with
   * `subMenuHeights` sizing the wrong element.
   */
  id: string;
  name: string;
  icon: string;
  path?: string;
  new?: boolean;
  /** Hidden entirely from anyone who is not an admin. */
  adminOnly?: boolean;
  /** Never rendered, for anyone. TailAdmin demo screens; their routes remain. */
  hidden?: boolean;
  subItems?: { name: string; path: string; pro?: boolean; new?: boolean }[];
};

@Component({
  selector: 'app-sidebar',
  imports: [
    CommonModule,
    RouterModule,
    SafeHtmlPipe
  ],
  templateUrl: './app-sidebar.component.html',
})
export class AppSidebarComponent {

  // Main nav items
  navItems: NavItem[] = [
    {
      icon: `<svg width="1em" height="1em" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg"><path fill-rule="evenodd" clip-rule="evenodd" d="M5.5 3.25C4.25736 3.25 3.25 4.25736 3.25 5.5V8.99998C3.25 10.2426 4.25736 11.25 5.5 11.25H9C10.2426 11.25 11.25 10.2426 11.25 8.99998V5.5C11.25 4.25736 10.2426 3.25 9 3.25H5.5ZM4.75 5.5C4.75 5.08579 5.08579 4.75 5.5 4.75H9C9.41421 4.75 9.75 5.08579 9.75 5.5V8.99998C9.75 9.41419 9.41421 9.74998 9 9.74998H5.5C5.08579 9.74998 4.75 9.41419 4.75 8.99998V5.5ZM5.5 12.75C4.25736 12.75 3.25 13.7574 3.25 15V18.5C3.25 19.7426 4.25736 20.75 5.5 20.75H9C10.2426 20.75 11.25 19.7427 11.25 18.5V15C11.25 13.7574 10.2426 12.75 9 12.75H5.5ZM4.75 15C4.75 14.5858 5.08579 14.25 5.5 14.25H9C9.41421 14.25 9.75 14.5858 9.75 15V18.5C9.75 18.9142 9.41421 19.25 9 19.25H5.5C5.08579 19.25 4.75 18.9142 4.75 18.5V15ZM12.75 5.5C12.75 4.25736 13.7574 3.25 15 3.25H18.5C19.7426 3.25 20.75 4.25736 20.75 5.5V8.99998C20.75 10.2426 19.7426 11.25 18.5 11.25H15C13.7574 11.25 12.75 10.2426 12.75 8.99998V5.5ZM15 4.75C14.5858 4.75 14.25 5.08579 14.25 5.5V8.99998C14.25 9.41419 14.5858 9.74998 15 9.74998H18.5C18.9142 9.74998 19.25 9.41419 19.25 8.99998V5.5C19.25 5.08579 18.9142 4.75 18.5 4.75H15ZM15 12.75C13.7574 12.75 12.75 13.7574 12.75 15V18.5C12.75 19.7426 13.7574 20.75 15 20.75H18.5C19.7426 20.75 20.75 19.7427 20.75 18.5V15C20.75 13.7574 19.7426 12.75 18.5 12.75H15ZM14.25 15C14.25 14.5858 14.5858 14.25 15 14.25H18.5C18.9142 14.25 19.25 14.5858 19.25 15V18.5C19.25 18.9142 18.9142 19.25 18.5 19.25H15C14.5858 19.25 14.25 18.9142 14.25 18.5V15Z" fill="currentColor"></path></svg>`,
      id: "dashboard",
      name: "Dashboard",
      path: "/",
    },
    {
      icon: `<svg xmlns="http://www.w3.org/2000/svg" width="1em" height="1em" viewBox="0 0 24 24" fill="none"><path fill-rule="evenodd" clip-rule="evenodd" d="M8 2C8.41421 2 8.75 2.33579 8.75 2.75V3.75H15.25V2.75C15.25 2.33579 15.5858 2 16 2C16.4142 2 16.75 2.33579 16.75 2.75V3.75H18.5C19.7426 3.75 20.75 4.75736 20.75 6V9V19C20.75 20.2426 19.7426 21.25 18.5 21.25H5.5C4.25736 21.25 3.25 20.2426 3.25 19V9V6C3.25 4.75736 4.25736 3.75 5.5 3.75H7.25V2.75C7.25 2.33579 7.58579 2 8 2ZM8 5.25H5.5C5.08579 5.25 4.75 5.58579 4.75 6V8.25H19.25V6C19.25 5.58579 18.9142 5.25 18.5 5.25H16H8ZM19.25 9.75H4.75V19C4.75 19.4142 5.08579 19.75 5.5 19.75H18.5C18.9142 19.75 19.25 19.4142 19.25 19V9.75Z" fill="currentColor"></path></svg>`,
      id: "calendar",
      name: "Calendar",
      path: "/calendar",
    },
    {
      // Tono's own screens start here. Everything below is TailAdmin's demo.
      icon: `<svg width="1em" height="1em" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg"><path fill-rule="evenodd" clip-rule="evenodd" d="M4.75 8.5C4.75 8.08579 5.08579 7.75 5.5 7.75H10.5C10.9142 7.75 11.25 8.08579 11.25 8.5C11.25 8.91421 10.9142 9.25 10.5 9.25H5.5C5.08579 9.25 4.75 8.91421 4.75 8.5ZM4.75 12C4.75 11.5858 5.08579 11.25 5.5 11.25H10.5C10.9142 11.25 11.25 11.5858 11.25 12C11.25 12.4142 10.9142 12.75 10.5 12.75H5.5C5.08579 12.75 4.75 12.4142 4.75 12ZM5.5 14.75C5.08579 14.75 4.75 15.0858 4.75 15.5C4.75 15.9142 5.08579 16.25 5.5 16.25H10.5C10.9142 16.25 11.25 15.9142 11.25 15.5C11.25 15.0858 10.9142 14.75 10.5 14.75H5.5ZM2 4.5C2 3.25736 3.00736 2.25 4.25 2.25H11.75C12.9926 2.25 14 3.25736 14 4.5V9.25H18.75C19.9926 9.25 21 10.2574 21 11.5V19.5C21 20.7426 19.9926 21.75 18.75 21.75H4.25C3.00736 21.75 2 20.7426 2 19.5V4.5ZM14 20.25H18.75C19.1642 20.25 19.5 19.9142 19.5 19.5V11.5C19.5 11.0858 19.1642 10.75 18.75 10.75H14V20.25ZM12.5 4.5C12.5 4.08579 12.1642 3.75 11.75 3.75H4.25C3.83579 3.75 3.5 4.08579 3.5 4.5V19.5C3.5 19.9142 3.83579 20.25 4.25 20.25H12.5V4.5ZM16 13.5C16 13.0858 16.3358 12.75 16.75 12.75H17.25C17.6642 12.75 18 13.0858 18 13.5C18 13.9142 17.6642 14.25 17.25 14.25H16.75C16.3358 14.25 16 13.9142 16 13.5ZM16.75 16.25C16.3358 16.25 16 16.5858 16 17C16 17.4142 16.3358 17.75 16.75 17.75H17.25C17.6642 17.75 18 17.4142 18 17C18 16.5858 17.6642 16.25 17.25 16.25H16.75Z" fill="currentColor"></path></svg>`,
      id: "branch",
      name: "Branch",
      path: "/branches",
    },
    {
      // A graduation cap. Students are the one screen both roles use daily,
      // which is why this entry carries no `adminOnly`: `studentRouter` has no
      // role gate at all, and `applyScope` narrows staff to their own branches
      // server-side.
      icon: `<svg width="1em" height="1em" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg"><path fill-rule="evenodd" clip-rule="evenodd" d="M11.6621 2.35107C11.8779 2.27594 12.1126 2.27594 12.3284 2.35107L22.2464 5.80263C22.5474 5.90741 22.749 6.19125 22.749 6.51002C22.749 6.82879 22.5474 7.11263 22.2464 7.21741L19.7493 8.08655V13.6042C19.7493 13.8189 19.6572 14.0234 19.4964 14.1658C18.8446 14.7431 17.3819 15.7185 15.7267 16.4041C14.4894 16.9165 13.1494 17.2668 11.9952 17.2668C10.8411 17.2668 9.50108 16.9165 8.26375 16.4041C6.60859 15.7185 5.14589 14.7431 4.49408 14.1658C4.33326 14.0234 4.24121 13.8189 4.24121 13.6042V8.08655L2.62109 7.52255V12.7495C2.62109 13.1637 2.28531 13.4995 1.87109 13.4995C1.45688 13.4995 1.12109 13.1637 1.12109 12.7495V6.51002C1.12109 6.19125 1.32268 5.90741 1.62366 5.80263L11.6621 2.35107ZM5.74121 8.60872V13.2451C6.36486 13.7423 7.55814 14.5199 8.83791 15.0498C9.98505 15.5249 11.1358 15.7668 11.9952 15.7668C12.8547 15.7668 14.0054 15.5249 15.1525 15.0498C16.4323 14.5199 17.6256 13.7423 18.2493 13.2451V8.60872L12.3284 10.6699C12.1126 10.7451 11.8779 10.7451 11.6621 10.6699L5.74121 8.60872ZM11.9952 3.85348L4.20055 6.51002L11.9952 9.16656L19.7899 6.51002L11.9952 3.85348ZM21.3711 15.7495C21.7853 15.7495 22.1211 16.0853 22.1211 16.4995V19.2495C22.1211 19.6637 21.7853 19.9995 21.3711 19.9995C20.9569 19.9995 20.6211 19.6637 20.6211 19.2495V16.4995C20.6211 16.0853 20.9569 15.7495 21.3711 15.7495Z" fill="currentColor"></path></svg>`,
      id: "students",
      name: "Students",
      path: "/students",
    },
    {
      // A clipboard with a tick. Checking students in is front-desk work and
      // the front desk is staff, so no `adminOnly`: the server scopes each
      // person to their own branches.
      icon: `<svg width="1em" height="1em" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M9 4.5H6.5A1.5 1.5 0 0 0 5 6v13.5A1.5 1.5 0 0 0 6.5 21h11a1.5 1.5 0 0 0 1.5-1.5V6a1.5 1.5 0 0 0-1.5-1.5H15M10.5 3h3a1.5 1.5 0 0 1 0 3h-3a1.5 1.5 0 0 1 0-3ZM9 13.5l2 2 4-4.5" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"></path></svg>`,
      id: "attendance",
      name: "Attendance",
      path: "/attendance",
    },
    {
      // A banknote. Staff see the summary too (roadmap D2), narrowed to their
      // own branches by the server, so no `adminOnly`.
      icon: `<svg width="1em" height="1em" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg"><rect x="2.5" y="6" width="19" height="12" rx="2" stroke="currentColor" stroke-width="1.5"></rect><circle cx="12" cy="12" r="2.5" stroke="currentColor" stroke-width="1.5"></circle><path d="M6 9.5v5M18 9.5v5" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"></path></svg>`,
      id: "payments",
      name: "Payments",
      path: "/payments",
    },
    {
      // A price tag. Staff read the list and pick from it when charging a
      // student, so no `adminOnly`; the server keeps the writes to admins.
      icon: `<svg width="1em" height="1em" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M3.5 12.2V4.5a1 1 0 0 1 1-1h7.7a1 1 0 0 1 .7.3l7.9 7.9a1 1 0 0 1 0 1.4l-7.7 7.7a1 1 0 0 1-1.4 0l-7.9-7.9a1 1 0 0 1-.3-.7Z" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"></path><circle cx="8" cy="8" r="1.5" stroke="currentColor" stroke-width="1.5"></circle></svg>`,
      id: "price-list",
      name: "Price list",
      path: "/price-list",
    },
    {
      icon: `<svg width="1em" height="1em" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg"><path fill-rule="evenodd" clip-rule="evenodd" d="M9 3.5C7.20507 3.5 5.75 4.95507 5.75 6.75C5.75 8.54493 7.20507 10 9 10C10.7949 10 12.25 8.54493 12.25 6.75C12.25 4.95507 10.7949 3.5 9 3.5ZM4.25 6.75C4.25 4.12665 6.37665 2 9 2C11.6234 2 13.75 4.12665 13.75 6.75C13.75 9.37335 11.6234 11.5 9 11.5C6.37665 11.5 4.25 9.37335 4.25 6.75ZM16.0154 3.53347C16.1553 3.14367 16.5847 2.94119 16.9745 3.0811C18.5533 3.64789 19.6835 5.15809 19.6835 6.93267C19.6835 8.70725 18.5533 10.2174 16.9745 10.7842C16.5847 10.9241 16.1553 10.7217 16.0154 10.3319C15.8755 9.94207 16.0779 9.51267 16.4677 9.37276C17.4652 9.01472 18.1835 8.05932 18.1835 6.93267C18.1835 5.80602 17.4652 4.85062 16.4677 4.49258C16.0779 4.35267 15.8755 3.92327 16.0154 3.53347ZM7.25 13.5C4.62665 13.5 2.5 15.6266 2.5 18.25V21.25C2.5 21.6642 2.83579 22 3.25 22C3.66421 22 4 21.6642 4 21.25V18.25C4 16.4551 5.45507 15 7.25 15H10.75C12.5449 15 14 16.4551 14 18.25V21.25C14 21.6642 14.3358 22 14.75 22C15.1642 22 15.5 21.6642 15.5 21.25V18.25C15.5 15.6266 13.3734 13.5 10.75 13.5H7.25ZM17.5061 14.0343C17.6155 13.6339 18.0287 13.398 18.4291 13.5074C20.3055 14.0201 21.6857 15.7371 21.6857 17.7778V20.75C21.6857 21.1642 21.3499 21.5 20.9357 21.5C20.5215 21.5 20.1857 21.1642 20.1857 20.75V17.7778C20.1857 16.4278 19.2725 15.2909 18.0331 14.9524C17.6327 14.843 17.3967 14.4347 17.5061 14.0343Z" fill="currentColor"></path></svg>`,
      id: "staff",
      name: "Staff",
      path: "/staff",
      // Unlike Branches, staff cannot use this screen at all — every route in
      // the profile module is `requireAdmin`. A visible entry would be a link
      // to a 403.
      adminOnly: true,
    },
    {
      id: "forms",
      name: "Forms",
      hidden: true,
      icon: `<svg width="1em" height="1em" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg"><path fill-rule="evenodd" clip-rule="evenodd" d="M5.5 3.25C4.25736 3.25 3.25 4.25736 3.25 5.5V18.5C3.25 19.7426 4.25736 20.75 5.5 20.75H18.5001C19.7427 20.75 20.7501 19.7426 20.7501 18.5V5.5C20.7501 4.25736 19.7427 3.25 18.5001 3.25H5.5ZM4.75 5.5C4.75 5.08579 5.08579 4.75 5.5 4.75H18.5001C18.9143 4.75 19.2501 5.08579 19.2501 5.5V18.5C19.2501 18.9142 18.9143 19.25 18.5001 19.25H5.5C5.08579 19.25 4.75 18.9142 4.75 18.5V5.5ZM6.25005 9.7143C6.25005 9.30008 6.58583 8.9643 7.00005 8.9643L17 8.96429C17.4143 8.96429 17.75 9.30008 17.75 9.71429C17.75 10.1285 17.4143 10.4643 17 10.4643L7.00005 10.4643C6.58583 10.4643 6.25005 10.1285 6.25005 9.7143ZM6.25005 14.2857C6.25005 13.8715 6.58583 13.5357 7.00005 13.5357H17C17.4143 13.5357 17.75 13.8715 17.75 14.2857C17.75 14.6999 17.4143 15.0357 17 15.0357H7.00005C6.58583 15.0357 6.25005 14.6999 6.25005 14.2857Z" fill="currentColor"></path></svg>`,
      subItems: [
        { name: "Form Elements", path: "/form-elements", pro: false }
      ],
    },
    {
      id: "tables",
      name: "Tables",
      hidden: true,
      icon: `<svg width="1em" height="1em" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg"><path fill-rule="evenodd" clip-rule="evenodd" d="M3.25 5.5C3.25 4.25736 4.25736 3.25 5.5 3.25H18.5C19.7426 3.25 20.75 4.25736 20.75 5.5V18.5C20.75 19.7426 19.7426 20.75 18.5 20.75H5.5C4.25736 20.75 3.25 19.7426 3.25 18.5V5.5ZM5.5 4.75C5.08579 4.75 4.75 5.08579 4.75 5.5V8.58325L19.25 8.58325V5.5C19.25 5.08579 18.9142 4.75 18.5 4.75H5.5ZM19.25 10.0833H15.416V13.9165H19.25V10.0833ZM13.916 10.0833L10.083 10.0833V13.9165L13.916 13.9165V10.0833ZM8.58301 10.0833H4.75V13.9165H8.58301V10.0833ZM4.75 18.5V15.4165H8.58301V19.25H5.5C5.08579 19.25 4.75 18.9142 4.75 18.5ZM10.083 19.25V15.4165L13.916 15.4165V19.25H10.083ZM15.416 19.25V15.4165H19.25V18.5C19.25 18.9142 18.9142 19.25 18.5 19.25H15.416Z" fill="currentColor"></path></svg>`,
      subItems: [
        { name: "Basic Tables", path: "/basic-tables", pro: false },
      ],
    },
    {
      id: "pages",
      name: "Pages",
      hidden: true,
      icon: `<svg width="1em" height="1em" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg"><path fill-rule="evenodd" clip-rule="evenodd" d="M8.50391 4.25C8.50391 3.83579 8.83969 3.5 9.25391 3.5H15.2777C15.4766 3.5 15.6674 3.57902 15.8081 3.71967L18.2807 6.19234C18.4214 6.333 18.5004 6.52376 18.5004 6.72268V16.75C18.5004 17.1642 18.1646 17.5 17.7504 17.5H16.248V17.4993H14.748V17.5H9.25391C8.83969 17.5 8.50391 17.1642 8.50391 16.75V4.25ZM14.748 19H9.25391C8.01126 19 7.00391 17.9926 7.00391 16.75V6.49854H6.24805C5.83383 6.49854 5.49805 6.83432 5.49805 7.24854V19.75C5.49805 20.1642 5.83383 20.5 6.24805 20.5H13.998C14.4123 20.5 14.748 20.1642 14.748 19.75L14.748 19ZM7.00391 4.99854V4.25C7.00391 3.00736 8.01127 2 9.25391 2H15.2777C15.8745 2 16.4468 2.23705 16.8687 2.659L19.3414 5.13168C19.7634 5.55364 20.0004 6.12594 20.0004 6.72268V16.75C20.0004 17.9926 18.9931 19 17.7504 19H16.248L16.248 19.75C16.248 20.9926 15.2407 22 13.998 22H6.24805C5.00541 22 3.99805 20.9926 3.99805 19.75V7.24854C3.99805 6.00589 5.00541 4.99854 6.24805 4.99854H7.00391Z" fill="currentColor"></path></svg>`,
      subItems: [
        { name: "Blank Page", path: "/blank", pro: false },
        { name: "404 Error", path: "/error-404", pro: false },
      ],
    },
  ];
  // Others nav items
  othersItems: NavItem[] = [
    {
      icon: `<svg width="1em" height="1em" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg"><path fill-rule="evenodd" clip-rule="evenodd" d="M12 2C11.5858 2 11.25 2.33579 11.25 2.75V12C11.25 12.4142 11.5858 12.75 12 12.75H21.25C21.6642 12.75 22 12.4142 22 12C22 6.47715 17.5228 2 12 2ZM12.75 11.25V3.53263C13.2645 3.57761 13.7659 3.66843 14.25 3.80098V3.80099C15.6929 4.19606 16.9827 4.96184 18.0104 5.98959C19.0382 7.01734 19.8039 8.30707 20.199 9.75C20.3316 10.2341 20.4224 10.7355 20.4674 11.25H12.75ZM2 12C2 7.25083 5.31065 3.27489 9.75 2.25415V3.80099C6.14748 4.78734 3.5 8.0845 3.5 12C3.5 16.6944 7.30558 20.5 12 20.5C15.9155 20.5 19.2127 17.8525 20.199 14.25H21.7459C20.7251 18.6894 16.7492 22 12 22C6.47715 22 2 17.5229 2 12Z" fill="currentColor"></path></svg>`,
      id: "charts",
      name: "Charts",
      hidden: true,
      subItems: [
        { name: "Line Chart", path: "/line-chart", pro: false },
        { name: "Bar Chart", path: "/bar-chart", pro: false },
      ],
    },
    {
      icon: `<svg width="1em" height="1em" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg"><path fill-rule="evenodd" clip-rule="evenodd" d="M11.665 3.75618C11.8762 3.65061 12.1247 3.65061 12.3358 3.75618L18.7807 6.97853L12.3358 10.2009C12.1247 10.3064 11.8762 10.3064 11.665 10.2009L5.22014 6.97853L11.665 3.75618ZM4.29297 8.19199V16.0946C4.29297 16.3787 4.45347 16.6384 4.70757 16.7654L11.25 20.0365V11.6512C11.1631 11.6205 11.0777 11.5843 10.9942 11.5425L4.29297 8.19199ZM12.75 20.037L19.2933 16.7654C19.5474 16.6384 19.7079 16.3787 19.7079 16.0946V8.19199L13.0066 11.5425C12.9229 11.5844 12.8372 11.6207 12.75 11.6515V20.037ZM13.0066 2.41453C12.3732 2.09783 11.6277 2.09783 10.9942 2.41453L4.03676 5.89316C3.27449 6.27429 2.79297 7.05339 2.79297 7.90563V16.0946C2.79297 16.9468 3.27448 17.7259 4.03676 18.1071L10.9942 21.5857L11.3296 20.9149L10.9942 21.5857C11.6277 21.9024 12.3732 21.9024 13.0066 21.5857L19.9641 18.1071C20.7264 17.7259 21.2079 16.9468 21.2079 16.0946V7.90563C21.2079 7.05339 20.7264 6.27429 19.9641 5.89316L13.0066 2.41453Z" fill="currentColor"></path></svg>`,
      id: "ui-elements",
      name: "UI Elements",
      hidden: true,
      subItems: [
        { name: "Alerts", path: "/alerts", pro: false },
        { name: "Avatar", path: "/avatars", pro: false },
        { name: "Badge", path: "/badge", pro: false },
        { name: "Buttons", path: "/buttons", pro: false },
        { name: "Images", path: "/images", pro: false },
        { name: "Videos", path: "/videos", pro: false },
      ],
    },
    {
      icon: `<svg width="1em" height="1em" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg"><path fill-rule="evenodd" clip-rule="evenodd" d="M14 2.75C14 2.33579 14.3358 2 14.75 2C15.1642 2 15.5 2.33579 15.5 2.75V5.73291L17.75 5.73291H19C19.4142 5.73291 19.75 6.0687 19.75 6.48291C19.75 6.89712 19.4142 7.23291 19 7.23291H18.5L18.5 12.2329C18.5 15.5691 15.9866 18.3183 12.75 18.6901V21.25C12.75 21.6642 12.4142 22 12 22C11.5858 22 11.25 21.6642 11.25 21.25V18.6901C8.01342 18.3183 5.5 15.5691 5.5 12.2329L5.5 7.23291H5C4.58579 7.23291 4.25 6.89712 4.25 6.48291C4.25 6.0687 4.58579 5.73291 5 5.73291L6.25 5.73291L8.5 5.73291L8.5 2.75C8.5 2.33579 8.83579 2 9.25 2C9.66421 2 10 2.33579 10 2.75L10 5.73291L14 5.73291V2.75ZM7 7.23291L7 12.2329C7 14.9943 9.23858 17.2329 12 17.2329C14.7614 17.2329 17 14.9943 17 12.2329L17 7.23291L7 7.23291Z" fill="currentColor"></path></svg>`,
      id: "authentication",
      name: "Authentication",
      hidden: true,
      subItems: [
        { name: "Sign In", path: "/signin", pro: false },
        { name: "Sign Up", path: "/signup", pro: false },
      ],
    },
  ];

  private readonly session = inject(SessionStore);

  /**
   * The main nav as rendered. Filtering is only safe because submenu keys are
   * derived from `NavItem.id` rather than from a position: `isAdmin` flips
   * *after* first render, when `GET /me` lands, so this list genuinely changes
   * length underneath an already-open submenu.
   *
   * `hidden` and `adminOnly` items are dropped from the array rather than hidden
   * with an `@if` inside a rendered `<li>`, which would leave an empty list item
   * and a tab stop behind.
   */
  get visibleNavItems(): NavItem[] {
    const isAdmin = this.session.isAdmin();
    return this.navItems.filter((nav) => !nav.hidden && (!nav.adminOnly || isAdmin));
  }

  /** The Others group as rendered. When empty, its heading is not rendered either. */
  get visibleOthersItems(): NavItem[] {
    return this.othersItems.filter((nav) => !nav.hidden);
  }

  /** Keyed by `${section}-${NavItem.id}`, never by index. */
  openSubmenu: string | null = null;
  subMenuHeights: { [key: string]: number } = {};
  @ViewChildren('subMenu') subMenuRefs!: QueryList<ElementRef>;

  readonly isExpanded$;
  readonly isMobileOpen$;
  readonly isHovered$;

  private subscription: Subscription = new Subscription();

  constructor(
    public sidebarService: SidebarService,
    private router: Router,
    private cdr: ChangeDetectorRef
  ) {
    this.isExpanded$ = this.sidebarService.isExpanded$;
    this.isMobileOpen$ = this.sidebarService.isMobileOpen$;
    this.isHovered$ = this.sidebarService.isHovered$;
  }

  ngOnInit() {
    // Subscribe to router events
    this.subscription.add(
      this.router.events.subscribe(event => {
        if (event instanceof NavigationEnd) {
          this.setActiveMenuFromRoute(this.router.url);
        }
      })
    );

    // Subscribe to combined observables to close submenus when all are false
    this.subscription.add(
      combineLatest([this.isExpanded$, this.isMobileOpen$, this.isHovered$]).subscribe(
        ([isExpanded, isMobileOpen, isHovered]) => {
          if (!isExpanded && !isMobileOpen && !isHovered) {
            // this.openSubmenu = null;
            // this.savedSubMenuHeights = { ...this.subMenuHeights };
            // this.subMenuHeights = {};
            this.cdr.detectChanges();
          } else {
            // Restore saved heights when reopening
            // this.subMenuHeights = { ...this.savedSubMenuHeights };
            // this.cdr.detectChanges();
          }
        }
      )
    );

    // Initial load
    this.setActiveMenuFromRoute(this.router.url);
  }

  ngOnDestroy() {
    // Clean up subscriptions
    this.subscription.unsubscribe();
  }

  isActive(path: string): boolean {
    return this.router.url === path;
  }

  toggleSubmenu(section: string, id: string) {
    const key = `${section}-${id}`;

    if (this.openSubmenu === key) {
      this.openSubmenu = null;
      this.subMenuHeights[key] = 0;
    } else {
      this.openSubmenu = key;

      setTimeout(() => {
        const el = document.getElementById(key);
        if (el) {
          this.subMenuHeights[key] = el.scrollHeight;
          this.cdr.detectChanges(); // Ensure UI updates
        }
      });
    }
  }

  onSidebarMouseEnter() {
    this.isExpanded$.subscribe(expanded => {
      if (!expanded) {
        this.sidebarService.setHovered(true);
      }
    }).unsubscribe();
  }

  private setActiveMenuFromRoute(currentUrl: string) {
    const menuGroups = [
      { items: this.navItems, prefix: 'main' },
      { items: this.othersItems, prefix: 'others' },
    ];

    menuGroups.forEach(group => {
      group.items.forEach(nav => {
        if (nav.subItems) {
          nav.subItems.forEach(subItem => {
            if (currentUrl === subItem.path) {
              const key = `${group.prefix}-${nav.id}`;
              this.openSubmenu = key;

              setTimeout(() => {
                const el = document.getElementById(key);
                if (el) {
                  this.subMenuHeights[key] = el.scrollHeight;
                  this.cdr.detectChanges(); // Ensure UI updates
                }
              });
            }
          });
        }
      });
    });
  }

  onSubmenuClick() {
    console.log('click submenu');
    this.isMobileOpen$.subscribe(isMobile => {
      if (isMobile) {
        this.sidebarService.setMobileOpen(false);
      }
    }).unsubscribe();
  }  

  
}
