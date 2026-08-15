/**
 * Hand-written to match supabase/migrations, in the shape
 * `supabase gen types typescript` produces.
 *
 * Once the project is linked, this file becomes generated output:
 *
 *   npm run db:types      # supabase gen types typescript --local
 *
 * Re-run it after every migration. Until then, keep it in step with the SQL by
 * hand — it is what gives the repositories real types instead of `any`.
 */

export type Json = string | number | boolean | null | { [key: string]: Json } | Json[];

export type OrganizationStatus = 'active' | 'suspended';
export type ProfileRole = 'platform_admin' | 'admin' | 'staff';
export type ProfileStatus = 'active' | 'inactive';
export type EnrollmentStatus = 'active' | 'inactive' | 'transferred';
export type GuardianRelationship =
  | 'mother'
  | 'father'
  | 'grandparent'
  | 'sibling'
  | 'guardian'
  | 'other';

type Timestamps = {
  created_at: string;
  updated_at: string;
};

export type Database = {
  public: {
    Tables: {
      organizations: {
        Row: Timestamps & {
          id: string;
          name: string;
          slug: string;
          status: OrganizationStatus;
          plan: string;
          billing_exempt: boolean;
          timezone: string;
          currency: string;
          locale: string;
          default_country: string;
        };
        Insert: {
          id?: string;
          name: string;
          slug: string;
          status?: OrganizationStatus;
          plan?: string;
          billing_exempt?: boolean;
          timezone?: string;
          currency?: string;
          locale?: string;
          default_country?: string;
          created_at?: string;
          updated_at?: string;
        };
        Update: Partial<Database['public']['Tables']['organizations']['Insert']>;
        Relationships: [];
      };

      profiles: {
        Row: Timestamps & {
          id: string;
          organization_id: string | null;
          first_name: string | null;
          middle_name: string | null;
          last_name: string | null;
          phone_no: string | null;
          email: string | null;
          role: ProfileRole;
          status: ProfileStatus;
        };
        Insert: {
          id: string;
          organization_id?: string | null;
          first_name?: string | null;
          middle_name?: string | null;
          last_name?: string | null;
          phone_no?: string | null;
          email?: string | null;
          role: ProfileRole;
          status?: ProfileStatus;
          created_at?: string;
          updated_at?: string;
        };
        Update: Partial<Database['public']['Tables']['profiles']['Insert']>;
        Relationships: [
          {
            foreignKeyName: 'profiles_organization_id_fkey';
            columns: ['organization_id'];
            isOneToOne: false;
            referencedRelation: 'organizations';
            referencedColumns: ['id'];
          },
        ];
      };

      profile_branches: {
        Row: {
          organization_id: string;
          profile_id: string;
          branch_id: string;
          created_at: string;
        };
        Insert: {
          organization_id: string;
          profile_id: string;
          branch_id: string;
          created_at?: string;
        };
        Update: Partial<Database['public']['Tables']['profile_branches']['Insert']>;
        // Composite foreign keys: both read the same organization_id column,
        // which is what makes a cross-tenant assignment unrepresentable.
        Relationships: [
          {
            foreignKeyName: 'profile_branches_profile_fkey';
            columns: ['profile_id', 'organization_id'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id', 'organization_id'];
          },
          {
            foreignKeyName: 'profile_branches_branch_fkey';
            columns: ['branch_id', 'organization_id'];
            isOneToOne: false;
            referencedRelation: 'branches';
            referencedColumns: ['id', 'organization_id'];
          },
        ];
      };

      branches: {
        Row: Timestamps & {
          id: string;
          organization_id: string;
          branch_name: string;
          phone_no: string | null;
          email: string | null;
          line_1: string;
          line_2: string | null;
          city_town: string;
          province: string;
          zip_code: string | null;
          country: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          branch_name: string;
          phone_no?: string | null;
          email?: string | null;
          line_1: string;
          line_2?: string | null;
          city_town: string;
          province: string;
          zip_code?: string | null;
          country: string;
          created_at?: string;
          updated_at?: string;
        };
        Update: Partial<Database['public']['Tables']['branches']['Insert']>;
        Relationships: [
          {
            foreignKeyName: 'branches_organization_id_fkey';
            columns: ['organization_id'];
            isOneToOne: false;
            referencedRelation: 'organizations';
            referencedColumns: ['id'];
          },
        ];
      };

      students: {
        Row: Timestamps & {
          id: string;
          organization_id: string;
          first_name: string;
          middle_name: string | null;
          last_name: string;
          phone_no: string | null;
          birthdate: string | null;
          school: string | null;
          deleted_at: string | null;
        };
        Insert: {
          id?: string;
          organization_id: string;
          first_name: string;
          middle_name?: string | null;
          last_name: string;
          phone_no?: string | null;
          birthdate?: string | null;
          school?: string | null;
          created_at?: string;
          updated_at?: string;
          deleted_at?: string | null;
        };
        Update: Partial<Database['public']['Tables']['students']['Insert']>;
        Relationships: [
          {
            foreignKeyName: 'students_organization_id_fkey';
            columns: ['organization_id'];
            isOneToOne: false;
            referencedRelation: 'organizations';
            referencedColumns: ['id'];
          },
        ];
      };

      guardians: {
        Row: Timestamps & {
          id: string;
          organization_id: string;
          first_name: string;
          middle_name: string | null;
          last_name: string;
          phone_no: string | null;
          email: string | null;
          line_1: string | null;
          line_2: string | null;
          city_town: string | null;
          province: string | null;
          zip_code: string | null;
          country: string | null;
          deleted_at: string | null;
        };
        Insert: {
          id?: string;
          organization_id: string;
          first_name: string;
          middle_name?: string | null;
          last_name: string;
          phone_no?: string | null;
          email?: string | null;
          line_1?: string | null;
          line_2?: string | null;
          city_town?: string | null;
          province?: string | null;
          zip_code?: string | null;
          country?: string | null;
          created_at?: string;
          updated_at?: string;
          deleted_at?: string | null;
        };
        Update: Partial<Database['public']['Tables']['guardians']['Insert']>;
        Relationships: [
          {
            foreignKeyName: 'guardians_organization_id_fkey';
            columns: ['organization_id'];
            isOneToOne: false;
            referencedRelation: 'organizations';
            referencedColumns: ['id'];
          },
        ];
      };

      student_branches: {
        Row: Timestamps & {
          id: string;
          organization_id: string;
          student_id: string;
          branch_id: string;
          status: EnrollmentStatus;
          enrolled_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          student_id: string;
          branch_id: string;
          status?: EnrollmentStatus;
          enrolled_at?: string;
          created_at?: string;
          updated_at?: string;
        };
        Update: Partial<Database['public']['Tables']['student_branches']['Insert']>;
        Relationships: [
          {
            foreignKeyName: 'student_branches_student_fkey';
            columns: ['student_id', 'organization_id'];
            isOneToOne: false;
            referencedRelation: 'students';
            referencedColumns: ['id', 'organization_id'];
          },
          {
            foreignKeyName: 'student_branches_branch_fkey';
            columns: ['branch_id', 'organization_id'];
            isOneToOne: false;
            referencedRelation: 'branches';
            referencedColumns: ['id', 'organization_id'];
          },
        ];
      };

      student_guardians: {
        Row: Timestamps & {
          organization_id: string;
          student_id: string;
          guardian_id: string;
          relationship: GuardianRelationship;
          is_primary: boolean;
        };
        Insert: {
          organization_id: string;
          student_id: string;
          guardian_id: string;
          relationship?: GuardianRelationship;
          is_primary?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Update: Partial<Database['public']['Tables']['student_guardians']['Insert']>;
        Relationships: [
          {
            foreignKeyName: 'student_guardians_student_fkey';
            columns: ['student_id', 'organization_id'];
            isOneToOne: false;
            referencedRelation: 'students';
            referencedColumns: ['id', 'organization_id'];
          },
          {
            foreignKeyName: 'student_guardians_guardian_fkey';
            columns: ['guardian_id', 'organization_id'];
            isOneToOne: false;
            referencedRelation: 'guardians';
            referencedColumns: ['id', 'organization_id'];
          },
        ];
      };
    };

    Views: {
      organization_active_students: {
        Row: {
          organization_id: string | null;
          active_students: number | null;
        };
        Relationships: [];
      };
      /** Which branches a guardian is reachable from, via their students. */
      guardian_branch_access: {
        Row: {
          organization_id: string | null;
          guardian_id: string | null;
          branch_id: string | null;
        };
        Relationships: [];
      };
    };

    /**
     * Empty on purpose. The multi-statement writes used to live here as RPCs;
     * they are transactions in the repositories now — see
     * `supabase/migrations/20260815120200_drop_rpc_functions.sql`.
     */
    Functions: Record<never, never>;

    Enums: Record<never, never>;
    CompositeTypes: Record<never, never>;
  };
};

/** Convenience aliases so repositories don't spell out the full path. */
type PublicTables = Database['public']['Tables'];
export type Row<T extends keyof PublicTables> = PublicTables[T]['Row'];
export type InsertRow<T extends keyof PublicTables> = PublicTables[T]['Insert'];
export type UpdateRow<T extends keyof PublicTables> = PublicTables[T]['Update'];
