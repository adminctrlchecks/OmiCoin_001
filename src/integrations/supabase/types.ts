export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "17.1"
  }
  public: {
    Tables: {
      audit_log: {
        Row: {
          action: string
          actor: string | null
          after: Json | null
          before: Json | null
          created_at: string
          id: number
          ip_hint: string | null
        }
        ComputedFields: never
        Insert: {
          action: string
          actor?: string | null
          after?: Json | null
          before?: Json | null
          created_at?: string
          id?: never
          ip_hint?: string | null
        }
        Update: {
          action?: string
          actor?: string | null
          after?: Json | null
          before?: Json | null
          created_at?: string
          id?: never
          ip_hint?: string | null
        }
        Relationships: []
      }
      coin_config: {
        Row: {
          fee_rate: number
          id: number
          max_amount: number
          max_supply: number
          name: string
          price_cents: number
          starting_cash_cents: number
          symbol: string
          trade_rate_per_min: number
          paused_reason: string | null
          trading_enabled: boolean
        }
        ComputedFields: never
        Insert: {
          fee_rate?: number
          id?: number
          max_amount?: number
          max_supply?: number
          name?: string
          price_cents?: number
          starting_cash_cents?: number
          symbol?: string
          trade_rate_per_min?: number
          paused_reason?: string | null
          trading_enabled?: boolean
        }
        Update: {
          fee_rate?: number
          id?: number
          max_amount?: number
          max_supply?: number
          name?: string
          price_cents?: number
          starting_cash_cents?: number
          symbol?: string
          trade_rate_per_min?: number
          paused_reason?: string | null
          trading_enabled?: boolean
        }
        Relationships: []
      }
      ledger: {
        Row: {
          amount: number
          cash_after_cents: number
          coins_after: number
          created_by: string | null
          fee_cents: number
          idx: number
          prev_hash: string
          price_cents: number
          price_version_id: number | null
          timestamp: string
          total_cents: number
          txid: string
          type: string
          wallet: string
          ledger_preimage: string | null
        }
        ComputedFields: "ledger_preimage"
        Insert: {
          amount: number
          cash_after_cents: number
          coins_after: number
          created_by?: string | null
          fee_cents: number
          idx: number
          prev_hash: string
          price_cents: number
          price_version_id?: number | null
          timestamp: string
          total_cents: number
          txid: string
          type: string
          wallet: string
        }
        Update: {
          amount?: number
          cash_after_cents?: number
          coins_after?: number
          created_by?: string | null
          fee_cents?: number
          idx?: number
          prev_hash?: string
          price_cents?: number
          price_version_id?: number | null
          timestamp?: string
          total_cents?: number
          txid?: string
          type?: string
          wallet?: string
        }
        Relationships: [
          {
            foreignKeyName: "ledger_price_version_id_fkey"
            columns: ["price_version_id"]
            isOneToOne: false
            referencedRelation: "price_versions"
            referencedColumns: ["id"]
          },
        ]
      }
      price_versions: {
        Row: {
          effective_from: string
          fee_bps: number
          id: number
          price_cents: number
          reason: string
          set_by: string | null
        }
        ComputedFields: never
        Insert: {
          effective_from?: string
          fee_bps: number
          id?: never
          price_cents: number
          reason: string
          set_by?: string | null
        }
        Update: {
          effective_from?: string
          fee_bps?: number
          id?: never
          price_cents?: number
          reason?: string
          set_by?: string | null
        }
        Relationships: []
      }
      profiles: {
        Row: {
          created_at: string
          display_name: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          display_name?: string | null
          user_id: string
        }
        Update: {
          created_at?: string
          display_name?: string | null
          user_id?: string
        }
        Relationships: []
      }
      trade_rate: {
        Row: {
          calls: number
          minute: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          calls?: number
          minute: string
          user_id: string
        }
        Update: {
          calls?: number
          minute?: string
          user_id?: string
        }
        Relationships: []
      }
      trade_requests: {
        Row: {
          created_at: string
          idem_key: string
          ledger_idx: number
          result: NonNullable<Json>
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          idem_key: string
          ledger_idx: number
          result: NonNullable<Json>
          user_id: string
        }
        Update: {
          created_at?: string
          idem_key?: string
          ledger_idx?: number
          result?: NonNullable<Json>
          user_id?: string
        }
        Relationships: []
      }
      treasury: {
        Row: {
          coins: number
          id: number
        }
        ComputedFields: never
        Insert: {
          coins: number
          id?: number
        }
        Update: {
          coins?: number
          id?: number
        }
        Relationships: []
      }
      user_roles: {
        Row: {
          id: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        ComputedFields: never
        Insert: {
          id?: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        Update: {
          id?: string
          role?: Database["public"]["Enums"]["app_role"]
          user_id?: string
        }
        Relationships: []
      }
      wallets: {
        Row: {
          frozen: boolean
          frozen_reason: string | null
          address: string
          cash_cents: number
          coins: number
          created_at: string
          secret_hash: string
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          address: string
          cash_cents: number
          coins?: number
          created_at?: string
          secret_hash?: string
          user_id?: string | null
        }
        Update: {
          address?: string
          cash_cents?: number
          coins?: number
          created_at?: string
          secret_hash?: string
          user_id?: string | null
        }
        Relationships: []
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      create_wallet: { Args: Record<PropertyKey, never>; Returns: Json }
      current_price: {
        Args: Record<PropertyKey, never>
        Returns: {
          effective_from: string
          fee_bps: number
          id: number
          price_cents: number
          reason: string
          set_by: string | null
        }
        SetofOptions: {
          from: "*"
          to: "price_versions"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      execute_trade: {
        Args: {
          p_amount: number
          p_idempotency_key: string
          p_price_version_id: number
          p_type: string
        }
        Returns: Json
      }
      get_quote: { Args: { p_amount: number; p_type: string }; Returns: Json }
      has_role: {
        Args: {
          _role: Database["public"]["Enums"]["app_role"]
          _user_id: string
        }
        Returns: boolean
      }
      ledger_append: {
        Args: {
          p_amount: number
          p_cash_after: number
          p_coins_after: number
          p_created_by?: string
          p_fee: number
          p_price: number
          p_price_version?: number
          p_total: number
          p_type: string
          p_wallet: string
        }
        Returns: {
          amount: number
          cash_after_cents: number
          coins_after: number
          created_by: string | null
          fee_cents: number
          idx: number
          prev_hash: string
          price_cents: number
          price_version_id: number | null
          timestamp: string
          total_cents: number
          txid: string
          type: string
          wallet: string
        }
        SetofOptions: {
          from: "*"
          to: "ledger"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      ledger_preimage: {
        Args: {
          l: Omit<
            Database["public"]["Tables"]["ledger"]["Row"],
            Database["public"]["Tables"]["ledger"]["ComputedFields"]
          >
        }
        Returns: string
      }
      ledger_stats: { Args: Record<PropertyKey, never>; Returns: Json }
      set_price: {
        Args: { p_fee_bps: number; p_price_cents: number; p_reason: string }
        Returns: {
          effective_from: string
          fee_bps: number
          id: number
          price_cents: number
          reason: string
          set_by: string | null
        }
        SetofOptions: {
          from: "*"
          to: "price_versions"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      set_trading: { Args: { p_enabled: boolean; p_reason: string }; Returns: Json }
      set_wallet_frozen: { Args: { p_address: string; p_frozen: boolean; p_reason: string }; Returns: undefined }
      adjust_supply: { Args: { p_delta: number; p_reason: string }; Returns: Json }
      admin_stats: { Args: Record<PropertyKey, never>; Returns: Json }
      admin_wallets: { Args: { p_search?: string; p_limit?: number }; Returns: Json }
      record_integrity_check: { Args: { p_source?: string }; Returns: Json }
      verify_ledger: { Args: Record<PropertyKey, never>; Returns: Json }
    }
    Enums: {
      app_role: "admin" | "user"
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {
      app_role: ["admin", "user"],
    },
  },
} as const
