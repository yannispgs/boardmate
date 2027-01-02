export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  graphql_public: {
    Tables: {
      [_ in never]: never
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      graphql: {
        Args: {
          extensions?: Json
          operationName?: string
          query?: string
          variables?: Json
        }
        Returns: Json
      }
    }
    Enums: {
      [_ in never]: never
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
  public: {
    Tables: {
      account_events: {
        Row: {
          city: string | null
          country: string | null
          detail: Json
          id: number
          ip: unknown
          kind: string | null
          occurred_at: string | null
          session_id: string | null
          user_agent: string | null
          user_id: string
        }
        Insert: {
          city?: string | null
          country?: string | null
          detail?: Json
          id?: number
          ip?: unknown
          kind?: string | null
          occurred_at?: string | null
          session_id?: string | null
          user_agent?: string | null
          user_id: string
        }
        Update: {
          city?: string | null
          country?: string | null
          detail?: Json
          id?: number
          ip?: unknown
          kind?: string | null
          occurred_at?: string | null
          session_id?: string | null
          user_agent?: string | null
          user_id?: string
        }
        Relationships: []
      }
      app_owner: {
        Row: {
          singleton: boolean
          user_id: string
        }
        Insert: {
          singleton?: boolean
          user_id: string
        }
        Update: {
          singleton?: boolean
          user_id?: string
        }
        Relationships: []
      }
      app_refusals: {
        Row: {
          id: number
          occurred_at: string | null
          user_id: string
        }
        Insert: {
          id?: number
          occurred_at?: string | null
          user_id: string
        }
        Update: {
          id?: number
          occurred_at?: string | null
          user_id?: string
        }
        Relationships: []
      }
      approved_sessions: {
        Row: {
          approved_at: string | null
          pass_id: number | null
          session_id: string
          user_id: string
        }
        Insert: {
          approved_at?: string | null
          pass_id?: number | null
          session_id: string
          user_id: string
        }
        Update: {
          approved_at?: string | null
          pass_id?: number | null
          session_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "approved_sessions_pass_id_fkey"
            columns: ["pass_id"]
            isOneToOne: false
            referencedRelation: "login_passes"
            referencedColumns: ["id"]
          },
        ]
      }
      audit_log: {
        Row: {
          action: string
          actor_email: string | null
          actor_id: string | null
          actor_roles: string[]
          changed_keys: string[] | null
          channel: string
          id: number
          new_value: Json | null
          occurred_at: string
          old_value: Json | null
          record_id: string
          record_label: string | null
          simulated: boolean
          table_name: string
          tx_id: number
        }
        Insert: {
          action: string
          actor_email?: string | null
          actor_id?: string | null
          actor_roles?: string[]
          changed_keys?: string[] | null
          channel: string
          id?: number
          new_value?: Json | null
          occurred_at?: string
          old_value?: Json | null
          record_id: string
          record_label?: string | null
          simulated?: boolean
          table_name: string
          tx_id: number
        }
        Update: {
          action?: string
          actor_email?: string | null
          actor_id?: string | null
          actor_roles?: string[]
          changed_keys?: string[] | null
          channel?: string
          id?: number
          new_value?: Json | null
          occurred_at?: string
          old_value?: Json | null
          record_id?: string
          record_label?: string | null
          simulated?: boolean
          table_name?: string
          tx_id?: number
        }
        Relationships: []
      }
      auth_rate_limits: {
        Row: {
          blocked_until: string | null
          count: number
          key: string
          updated_at: string
          violations: number
          window_start: string
        }
        Insert: {
          blocked_until?: string | null
          count?: number
          key: string
          updated_at?: string
          violations?: number
          window_start?: string
        }
        Update: {
          blocked_until?: string | null
          count?: number
          key?: string
          updated_at?: string
          violations?: number
          window_start?: string
        }
        Relationships: []
      }
      blocked_ips: {
        Row: {
          blocked_at: string | null
          blocked_by: string | null
          incident_id: number | null
          ip: unknown
          reason: string
          until: string | null
        }
        Insert: {
          blocked_at?: string | null
          blocked_by?: string | null
          incident_id?: number | null
          ip: unknown
          reason: string
          until?: string | null
        }
        Update: {
          blocked_at?: string | null
          blocked_by?: string | null
          incident_id?: number | null
          ip?: unknown
          reason?: string
          until?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "blocked_ips_incident_id_fkey"
            columns: ["incident_id"]
            isOneToOne: false
            referencedRelation: "security_incidents"
            referencedColumns: ["id"]
          },
        ]
      }
      boardgames: {
        Row: {
          avg_duration_min: number | null
          board_generator: string | null
          created_at: string
          dice: Json | null
          end_camps: Json | null
          has_games: boolean
          id: string
          is_active: boolean
          is_chainable: boolean
          is_timed: boolean
          kind: string
          logo_url: string | null
          max_players: number | null
          milestones: Json | null
          min_players: number | null
          name: string
          phases: Json | null
          rec_max_players: number | null
          rec_min_players: number | null
          round_goals: Json
          round_limit: number | null
          round_limit_by_players: Json
          scoring: Json | null
          stages: Json | null
          tags: string[]
          team_formats: Json | null
          track_seat_stats: boolean
          turn_count_varies: boolean
          turn_mode: string
        }
        Insert: {
          avg_duration_min?: number | null
          board_generator?: string | null
          created_at?: string
          dice?: Json | null
          end_camps?: Json | null
          has_games?: boolean
          id?: string
          is_active?: boolean
          is_chainable?: boolean
          is_timed?: boolean
          kind?: string
          logo_url?: string | null
          max_players?: number | null
          milestones?: Json | null
          min_players?: number | null
          name: string
          phases?: Json | null
          rec_max_players?: number | null
          rec_min_players?: number | null
          round_goals?: Json
          round_limit?: number | null
          round_limit_by_players?: Json
          scoring?: Json | null
          stages?: Json | null
          tags?: string[]
          team_formats?: Json | null
          track_seat_stats?: boolean
          turn_count_varies?: boolean
          turn_mode?: string
        }
        Update: {
          avg_duration_min?: number | null
          board_generator?: string | null
          created_at?: string
          dice?: Json | null
          end_camps?: Json | null
          has_games?: boolean
          id?: string
          is_active?: boolean
          is_chainable?: boolean
          is_timed?: boolean
          kind?: string
          logo_url?: string | null
          max_players?: number | null
          milestones?: Json | null
          min_players?: number | null
          name?: string
          phases?: Json | null
          rec_max_players?: number | null
          rec_min_players?: number | null
          round_goals?: Json
          round_limit?: number | null
          round_limit_by_players?: Json
          scoring?: Json | null
          stages?: Json | null
          tags?: string[]
          team_formats?: Json | null
          track_seat_stats?: boolean
          turn_count_varies?: boolean
          turn_mode?: string
        }
        Relationships: []
      }
      config_templates: {
        Row: {
          boardgame_id: string
          fields: Json
        }
        Insert: {
          boardgame_id: string
          fields?: Json
        }
        Update: {
          boardgame_id?: string
          fields?: Json
        }
        Relationships: [
          {
            foreignKeyName: "config_templates_boardgame_id_fkey"
            columns: ["boardgame_id"]
            isOneToOne: true
            referencedRelation: "boardgames"
            referencedColumns: ["id"]
          },
        ]
      }
      configs: {
        Row: {
          boardgame_id: string
          created_at: string
          id: string
          name: string
          values: Json
        }
        Insert: {
          boardgame_id: string
          created_at?: string
          id?: string
          name: string
          values?: Json
        }
        Update: {
          boardgame_id?: string
          created_at?: string
          id?: string
          name?: string
          values?: Json
        }
        Relationships: [
          {
            foreignKeyName: "configs_boardgame_id_fkey"
            columns: ["boardgame_id"]
            isOneToOne: false
            referencedRelation: "boardgames"
            referencedColumns: ["id"]
          },
        ]
      }
      csp_alerts: {
        Row: {
          attempted_at: string
          blocked: string
          directive: string
          id: number
          sent: boolean
        }
        Insert: {
          attempted_at: string
          blocked: string
          directive: string
          id?: never
          sent?: boolean
        }
        Update: {
          attempted_at?: string
          blocked?: string
          directive?: string
          id?: never
          sent?: boolean
        }
        Relationships: []
      }
      dice_rolls: {
        Row: {
          created_at: string
          game_id: string
          id: string
          value: number
        }
        Insert: {
          created_at?: string
          game_id: string
          id?: string
          value: number
        }
        Update: {
          created_at?: string
          game_id?: string
          id?: string
          value?: number
        }
        Relationships: [
          {
            foreignKeyName: "dice_rolls_game_id_fkey"
            columns: ["game_id"]
            isOneToOne: false
            referencedRelation: "games"
            referencedColumns: ["id"]
          },
        ]
      }
      extension_scenarios: {
        Row: {
          board_spec: Json | null
          extension_id: string
          id: string
          is_official: boolean
          name: string
          sort_order: number
          target_score: number | null
        }
        Insert: {
          board_spec?: Json | null
          extension_id: string
          id?: string
          is_official?: boolean
          name: string
          sort_order?: number
          target_score?: number | null
        }
        Update: {
          board_spec?: Json | null
          extension_id?: string
          id?: string
          is_official?: boolean
          name?: string
          sort_order?: number
          target_score?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "extension_scenarios_extension_id_fkey"
            columns: ["extension_id"]
            isOneToOne: false
            referencedRelation: "extensions"
            referencedColumns: ["id"]
          },
        ]
      }
      extensions: {
        Row: {
          base_game_id: string
          changes_board: boolean
          config_fields: Json
          created_at: string
          has_scenarios: boolean
          id: string
          is_active: boolean
          key: string | null
          name: string
          round_goals: Json
          scoring_delta: Json | null
          sort_order: number
          target_modifier: number
        }
        Insert: {
          base_game_id: string
          changes_board?: boolean
          config_fields?: Json
          created_at?: string
          has_scenarios?: boolean
          id?: string
          is_active?: boolean
          key?: string | null
          name: string
          round_goals?: Json
          scoring_delta?: Json | null
          sort_order?: number
          target_modifier?: number
        }
        Update: {
          base_game_id?: string
          changes_board?: boolean
          config_fields?: Json
          created_at?: string
          has_scenarios?: boolean
          id?: string
          is_active?: boolean
          key?: string | null
          name?: string
          round_goals?: Json
          scoring_delta?: Json | null
          sort_order?: number
          target_modifier?: number
        }
        Relationships: [
          {
            foreignKeyName: "extensions_base_game_id_fkey"
            columns: ["base_game_id"]
            isOneToOne: false
            referencedRelation: "boardgames"
            referencedColumns: ["id"]
          },
        ]
      }
      faq_entries: {
        Row: {
          answer: string
          boardgame_id: string | null
          created_at: string
          extension_id: string | null
          id: string
          kind: string
          question: string
          sort_order: number
        }
        Insert: {
          answer: string
          boardgame_id?: string | null
          created_at?: string
          extension_id?: string | null
          id?: string
          kind?: string
          question: string
          sort_order?: number
        }
        Update: {
          answer?: string
          boardgame_id?: string | null
          created_at?: string
          extension_id?: string | null
          id?: string
          kind?: string
          question?: string
          sort_order?: number
        }
        Relationships: [
          {
            foreignKeyName: "faq_entries_boardgame_id_fkey"
            columns: ["boardgame_id"]
            isOneToOne: false
            referencedRelation: "boardgames"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "faq_entries_extension_id_fkey"
            columns: ["extension_id"]
            isOneToOne: false
            referencedRelation: "extensions"
            referencedColumns: ["id"]
          },
        ]
      }
      feedback: {
        Row: {
          created_at: string
          id: string
          message: string
          status: string
        }
        Insert: {
          created_at?: string
          id?: string
          message: string
          status?: string
        }
        Update: {
          created_at?: string
          id?: string
          message?: string
          status?: string
        }
        Relationships: []
      }
      game_extensions: {
        Row: {
          extension_id: string
          game_id: string
          scenario_id: string | null
        }
        Insert: {
          extension_id: string
          game_id: string
          scenario_id?: string | null
        }
        Update: {
          extension_id?: string
          game_id?: string
          scenario_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "game_extensions_extension_id_fkey"
            columns: ["extension_id"]
            isOneToOne: false
            referencedRelation: "extensions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "game_extensions_game_id_fkey"
            columns: ["game_id"]
            isOneToOne: false
            referencedRelation: "games"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "game_extensions_scenario_id_fkey"
            columns: ["scenario_id"]
            isOneToOne: false
            referencedRelation: "extension_scenarios"
            referencedColumns: ["id"]
          },
        ]
      }
      game_milestones: {
        Row: {
          created_at: string
          game_id: string
          id: string
          milestone_key: string
          player_id: string
          points: number | null
          stage: number | null
        }
        Insert: {
          created_at?: string
          game_id: string
          id?: string
          milestone_key: string
          player_id: string
          points?: number | null
          stage?: number | null
        }
        Update: {
          created_at?: string
          game_id?: string
          id?: string
          milestone_key?: string
          player_id?: string
          points?: number | null
          stage?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "game_milestones_game_id_fkey"
            columns: ["game_id"]
            isOneToOne: false
            referencedRelation: "games"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "game_milestones_player_id_fkey"
            columns: ["player_id"]
            isOneToOne: false
            referencedRelation: "players"
            referencedColumns: ["id"]
          },
        ]
      }
      game_phases: {
        Row: {
          duration_s: number
          game_id: string
          laps: number | null
          phase_key: string
          stage: number
        }
        Insert: {
          duration_s?: number
          game_id: string
          laps?: number | null
          phase_key: string
          stage: number
        }
        Update: {
          duration_s?: number
          game_id?: string
          laps?: number | null
          phase_key?: string
          stage?: number
        }
        Relationships: [
          {
            foreignKeyName: "game_phases_game_id_fkey"
            columns: ["game_id"]
            isOneToOne: false
            referencedRelation: "games"
            referencedColumns: ["id"]
          },
        ]
      }
      game_players: {
        Row: {
          end_fate: string | null
          game_id: string
          is_winner: boolean
          player_id: string
          score: number | null
          score_breakdown: Json | null
          season: number
          seat_order: number
          team: number | null
        }
        Insert: {
          end_fate?: string | null
          game_id: string
          is_winner?: boolean
          player_id: string
          score?: number | null
          score_breakdown?: Json | null
          season?: number
          seat_order: number
          team?: number | null
        }
        Update: {
          end_fate?: string | null
          game_id?: string
          is_winner?: boolean
          player_id?: string
          score?: number | null
          score_breakdown?: Json | null
          season?: number
          seat_order?: number
          team?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "game_players_game_id_fkey"
            columns: ["game_id"]
            isOneToOne: false
            referencedRelation: "games"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "game_players_player_id_fkey"
            columns: ["player_id"]
            isOneToOne: false
            referencedRelation: "players"
            referencedColumns: ["id"]
          },
        ]
      }
      game_stage_passes: {
        Row: {
          created_at: string
          game_id: string
          id: string
          player_id: string
          stage: number
        }
        Insert: {
          created_at?: string
          game_id: string
          id?: string
          player_id: string
          stage: number
        }
        Update: {
          created_at?: string
          game_id?: string
          id?: string
          player_id?: string
          stage?: number
        }
        Relationships: [
          {
            foreignKeyName: "game_stage_passes_game_id_fkey"
            columns: ["game_id"]
            isOneToOne: false
            referencedRelation: "games"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "game_stage_passes_player_id_fkey"
            columns: ["player_id"]
            isOneToOne: false
            referencedRelation: "players"
            referencedColumns: ["id"]
          },
        ]
      }
      game_stage_scores: {
        Row: {
          cleared: boolean
          game_id: string
          hedged: boolean
          player_id: string
          points: number
          stage: number
        }
        Insert: {
          cleared?: boolean
          game_id: string
          hedged?: boolean
          player_id: string
          points?: number
          stage: number
        }
        Update: {
          cleared?: boolean
          game_id?: string
          hedged?: boolean
          player_id?: string
          points?: number
          stage?: number
        }
        Relationships: [
          {
            foreignKeyName: "game_stage_scores_game_id_fkey"
            columns: ["game_id"]
            isOneToOne: false
            referencedRelation: "games"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "game_stage_scores_player_id_fkey"
            columns: ["player_id"]
            isOneToOne: false
            referencedRelation: "players"
            referencedColumns: ["id"]
          },
        ]
      }
      game_stages: {
        Row: {
          game_id: string
          goal_key: string
          goal_params: Json
          stage: number
          turns: number
        }
        Insert: {
          game_id: string
          goal_key: string
          goal_params?: Json
          stage: number
          turns: number
        }
        Update: {
          game_id?: string
          goal_key?: string
          goal_params?: Json
          stage?: number
          turns?: number
        }
        Relationships: [
          {
            foreignKeyName: "game_stages_game_id_fkey"
            columns: ["game_id"]
            isOneToOne: false
            referencedRelation: "games"
            referencedColumns: ["id"]
          },
        ]
      }
      game_turns: {
        Row: {
          blocked_by_player_id: string | null
          created_at: string
          duration_s: number
          game_id: string
          id: string
          opened_season: number | null
          overtime_s: number
          pause_count: number
          pause_duration_s: number
          player_id: string | null
          round: number
          stage: number | null
          turn_no: number
          waited_s: number | null
        }
        Insert: {
          blocked_by_player_id?: string | null
          created_at?: string
          duration_s: number
          game_id: string
          id?: string
          opened_season?: number | null
          overtime_s?: number
          pause_count?: number
          pause_duration_s?: number
          player_id?: string | null
          round: number
          stage?: number | null
          turn_no: number
          waited_s?: number | null
        }
        Update: {
          blocked_by_player_id?: string | null
          created_at?: string
          duration_s?: number
          game_id?: string
          id?: string
          opened_season?: number | null
          overtime_s?: number
          pause_count?: number
          pause_duration_s?: number
          player_id?: string | null
          round?: number
          stage?: number | null
          turn_no?: number
          waited_s?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "game_turns_blocked_by_player_id_fkey"
            columns: ["blocked_by_player_id"]
            isOneToOne: false
            referencedRelation: "players"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "game_turns_game_id_fkey"
            columns: ["game_id"]
            isOneToOne: false
            referencedRelation: "games"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "game_turns_player_id_fkey"
            columns: ["player_id"]
            isOneToOne: false
            referencedRelation: "players"
            referencedColumns: ["id"]
          },
        ]
      }
      games: {
        Row: {
          boardgame_id: string
          config_id: string | null
          config_values: Json | null
          current_player_id: string | null
          ended_at: string | null
          id: string
          milestone_draw: Json | null
          mode: string
          phase: number
          play_started_at: string | null
          round: number
          scoring_lock: string | null
          scoring_locked_at: string | null
          session_id: string
          stage: number
          started_at: string
          status: string
          tie_break: Json | null
          turn: number
        }
        Insert: {
          boardgame_id: string
          config_id?: string | null
          config_values?: Json | null
          current_player_id?: string | null
          ended_at?: string | null
          id?: string
          milestone_draw?: Json | null
          mode?: string
          phase?: number
          play_started_at?: string | null
          round?: number
          scoring_lock?: string | null
          scoring_locked_at?: string | null
          session_id?: string
          stage?: number
          started_at?: string
          status?: string
          tie_break?: Json | null
          turn?: number
        }
        Update: {
          boardgame_id?: string
          config_id?: string | null
          config_values?: Json | null
          current_player_id?: string | null
          ended_at?: string | null
          id?: string
          milestone_draw?: Json | null
          mode?: string
          phase?: number
          play_started_at?: string | null
          round?: number
          scoring_lock?: string | null
          scoring_locked_at?: string | null
          session_id?: string
          stage?: number
          started_at?: string
          status?: string
          tie_break?: Json | null
          turn?: number
        }
        Relationships: [
          {
            foreignKeyName: "games_boardgame_id_fkey"
            columns: ["boardgame_id"]
            isOneToOne: false
            referencedRelation: "boardgames"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "games_config_id_fkey"
            columns: ["config_id"]
            isOneToOne: false
            referencedRelation: "configs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "games_current_player_id_fkey"
            columns: ["current_player_id"]
            isOneToOne: false
            referencedRelation: "players"
            referencedColumns: ["id"]
          },
        ]
      }
      login_passes: {
        Row: {
          change_sent_at: string | null
          city: string | null
          consumed_at: string | null
          country: string | null
          created_at: string | null
          expires_at: string
          id: number
          ip: unknown
          new_email: string | null
          session_id: string | null
          user_agent: string | null
          user_id: string
          via: string
        }
        Insert: {
          change_sent_at?: string | null
          city?: string | null
          consumed_at?: string | null
          country?: string | null
          created_at?: string | null
          expires_at: string
          id?: number
          ip?: unknown
          new_email?: string | null
          session_id?: string | null
          user_agent?: string | null
          user_id: string
          via: string
        }
        Update: {
          change_sent_at?: string | null
          city?: string | null
          consumed_at?: string | null
          country?: string | null
          created_at?: string | null
          expires_at?: string
          id?: number
          ip?: unknown
          new_email?: string | null
          session_id?: string | null
          user_agent?: string | null
          user_id?: string
          via?: string
        }
        Relationships: []
      }
      mcp_clients: {
        Row: {
          created_at: string
          id: string
          name: string
          redirect_uris: string[]
        }
        Insert: {
          created_at?: string
          id?: string
          name: string
          redirect_uris: string[]
        }
        Update: {
          created_at?: string
          id?: string
          name?: string
          redirect_uris?: string[]
        }
        Relationships: []
      }
      mcp_codes: {
        Row: {
          client_id: string
          code_challenge: string
          expires_at: string
          hash: string
          redirect_uri: string
          used_at: string | null
          user_id: string
        }
        Insert: {
          client_id: string
          code_challenge: string
          expires_at: string
          hash: string
          redirect_uri: string
          used_at?: string | null
          user_id: string
        }
        Update: {
          client_id?: string
          code_challenge?: string
          expires_at?: string
          hash?: string
          redirect_uri?: string
          used_at?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "mcp_codes_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "mcp_clients"
            referencedColumns: ["id"]
          },
        ]
      }
      mcp_tokens: {
        Row: {
          client_id: string
          created_at: string
          expires_at: string
          family: string
          hash: string
          kind: string
          revoked_at: string | null
          used_at: string | null
          user_id: string
        }
        Insert: {
          client_id: string
          created_at?: string
          expires_at: string
          family: string
          hash: string
          kind: string
          revoked_at?: string | null
          used_at?: string | null
          user_id: string
        }
        Update: {
          client_id?: string
          created_at?: string
          expires_at?: string
          family?: string
          hash?: string
          kind?: string
          revoked_at?: string | null
          used_at?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "mcp_tokens_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "mcp_clients"
            referencedColumns: ["id"]
          },
        ]
      }
      permission_simulations: {
        Row: {
          expires_at: string
          role_ids: string[]
          started_at: string
          user_id: string
        }
        Insert: {
          expires_at: string
          role_ids: string[]
          started_at?: string
          user_id: string
        }
        Update: {
          expires_at?: string
          role_ids?: string[]
          started_at?: string
          user_id?: string
        }
        Relationships: []
      }
      permissions: {
        Row: {
          action: string
          billable: boolean
          key: string
          label: string
          section: string
          sort_order: number
        }
        Insert: {
          action: string
          billable?: boolean
          key: string
          label: string
          section: string
          sort_order?: number
        }
        Update: {
          action?: string
          billable?: boolean
          key?: string
          label?: string
          section?: string
          sort_order?: number
        }
        Relationships: []
      }
      players: {
        Row: {
          created_at: string
          has_played: boolean
          id: string
          is_active: boolean
          name: string
        }
        Insert: {
          created_at?: string
          has_played?: boolean
          id?: string
          is_active?: boolean
          name: string
        }
        Update: {
          created_at?: string
          has_played?: boolean
          id?: string
          is_active?: boolean
          name?: string
        }
        Relationships: []
      }
      role_permissions: {
        Row: {
          permission_key: string
          role_id: string
        }
        Insert: {
          permission_key: string
          role_id: string
        }
        Update: {
          permission_key?: string
          role_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "role_permissions_permission_key_fkey"
            columns: ["permission_key"]
            isOneToOne: false
            referencedRelation: "permissions"
            referencedColumns: ["key"]
          },
          {
            foreignKeyName: "role_permissions_role_id_fkey"
            columns: ["role_id"]
            isOneToOne: false
            referencedRelation: "roles"
            referencedColumns: ["id"]
          },
        ]
      }
      roles: {
        Row: {
          created_at: string
          description: string | null
          id: string
          is_admin: boolean
          is_system: boolean
          key: string
          label: string
        }
        Insert: {
          created_at?: string
          description?: string | null
          id?: string
          is_admin?: boolean
          is_system?: boolean
          key: string
          label: string
        }
        Update: {
          created_at?: string
          description?: string | null
          id?: string
          is_admin?: boolean
          is_system?: boolean
          key?: string
          label?: string
        }
        Relationships: []
      }
      score_events: {
        Row: {
          created_at: string
          game_id: string
          id: string
          player_id: string
          round: number
          score: number
        }
        Insert: {
          created_at?: string
          game_id: string
          id?: string
          player_id: string
          round?: number
          score: number
        }
        Update: {
          created_at?: string
          game_id?: string
          id?: string
          player_id?: string
          round?: number
          score?: number
        }
        Relationships: [
          {
            foreignKeyName: "score_events_game_id_fkey"
            columns: ["game_id"]
            isOneToOne: false
            referencedRelation: "games"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "score_events_player_id_fkey"
            columns: ["player_id"]
            isOneToOne: false
            referencedRelation: "players"
            referencedColumns: ["id"]
          },
        ]
      }
      security_incidents: {
        Row: {
          actions_taken: string[]
          auth_method: string | null
          city: string | null
          country: string | null
          email: string | null
          handled_at: string | null
          handled_by: string | null
          id: number
          ip: unknown
          ip_verified: boolean
          kind: string | null
          notified_at: string | null
          occurred_at: string | null
          processed_at: string | null
          session_id: string | null
          user_agent: string | null
          user_id: string | null
        }
        Insert: {
          actions_taken?: string[]
          auth_method?: string | null
          city?: string | null
          country?: string | null
          email?: string | null
          handled_at?: string | null
          handled_by?: string | null
          id?: number
          ip?: unknown
          ip_verified?: boolean
          kind?: string | null
          notified_at?: string | null
          occurred_at?: string | null
          processed_at?: string | null
          session_id?: string | null
          user_agent?: string | null
          user_id?: string | null
        }
        Update: {
          actions_taken?: string[]
          auth_method?: string | null
          city?: string | null
          country?: string | null
          email?: string | null
          handled_at?: string | null
          handled_by?: string | null
          id?: number
          ip?: unknown
          ip_verified?: boolean
          kind?: string | null
          notified_at?: string | null
          occurred_at?: string | null
          processed_at?: string | null
          session_id?: string | null
          user_agent?: string | null
          user_id?: string | null
        }
        Relationships: []
      }
      user_roles: {
        Row: {
          created_at: string
          role_id: string
          user_id: string
        }
        Insert: {
          created_at?: string
          role_id: string
          user_id: string
        }
        Update: {
          created_at?: string
          role_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "user_roles_role_id_fkey"
            columns: ["role_id"]
            isOneToOne: false
            referencedRelation: "roles"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      accounts: {
        Args: never
        Returns: {
          created_at: string
          email: string
          last_sign_in_at: string
          user_id: string
        }[]
      }
      add_drawn_milestone: {
        Args: {
          p_boardgame: string
          p_hint: string
          p_key: string
          p_label: string
          p_points: number
        }
        Returns: undefined
      }
      advance_turn: {
        Args: {
          p_from: Json
          p_game: string
          p_next: Json
          p_passing?: boolean
          p_phase_key?: string
          p_season?: number
          p_turn: Json
        }
        Returns: undefined
      }
      approve_existing_sessions: { Args: never; Returns: undefined }
      assert_activation_permission: {
        Args: { p_family: string; p_now: boolean; p_was: boolean }
        Returns: undefined
      }
      audit_actor_roles: { Args: never; Returns: string[] }
      audit_changed_keys: {
        Args: { p_new: Json; p_old: Json }
        Returns: string[]
      }
      audit_game_label: { Args: { p_game_id: string }; Returns: string }
      audit_label: { Args: { p_row: Json; p_table: string }; Returns: string }
      audit_write: {
        Args: {
          p_action: string
          p_derived: string[]
          p_keys: string[]
          p_new: Json
          p_old: Json
          p_table: string
        }
        Returns: undefined
      }
      can_give_role: { Args: { p_role_id: string }; Returns: boolean }
      check_auth_rate_limit: {
        Args: {
          p_base_block_s?: number
          p_key: string
          p_max?: number
          p_max_block_s?: number
          p_window_s?: number
        }
        Returns: {
          allowed: boolean
          retry_after_s: number
        }[]
      }
      check_server_secret: { Args: { p_secret: string }; Returns: undefined }
      claim_scoring: {
        Args: { p_device: string; p_game: string; p_take_over?: boolean }
        Returns: {
          holder: string
          locked_at: string
          status: string
        }[]
      }
      close_phase: {
        Args: {
          p_duration: number
          p_from: Json
          p_game: string
          p_held?: number
          p_next: Json
          p_phase_key: string
        }
        Returns: undefined
      }
      close_user_sessions: { Args: { p_user_id: string }; Returns: number }
      confirm_csp_alert: {
        Args: { p_id: number; p_secret: string }
        Returns: undefined
      }
      correct_party_time: {
        Args: { p_dates: Json; p_game: string; p_phases: Json; p_turns: Json }
        Returns: undefined
      }
      create_finished_game: {
        Args: {
          p_boardgame: string
          p_ended_at: string
          p_extensions?: Json
          p_mode: string
          p_players: Json
          p_stage_scores?: Json
          p_stages?: Json
          p_tie_break?: Json
        }
        Returns: {
          boardgame_id: string
          config_id: string | null
          config_values: Json | null
          current_player_id: string | null
          ended_at: string | null
          id: string
          milestone_draw: Json | null
          mode: string
          phase: number
          play_started_at: string | null
          round: number
          scoring_lock: string | null
          scoring_locked_at: string | null
          session_id: string
          stage: number
          started_at: string
          status: string
          tie_break: Json | null
          turn: number
        }
        SetofOptions: {
          from: "*"
          to: "games"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      create_role: {
        Args: {
          p_description?: string
          p_key: string
          p_label: string
          p_permission_keys: string[]
        }
        Returns: {
          created_at: string
          description: string | null
          id: string
          is_admin: boolean
          is_system: boolean
          key: string
          label: string
        }
        SetofOptions: {
          from: "*"
          to: "roles"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      current_role_simulation: {
        Args: never
        Returns: {
          expires_at: string
          role_ids: string[]
          role_labels: string[]
          started_at: string
        }[]
      }
      draw_milestone: {
        Args: { p_drawn: boolean; p_game: string; p_key: string }
        Returns: undefined
      }
      edit_drawn_milestone: {
        Args: {
          p_boardgame: string
          p_hint: string
          p_key: string
          p_label: string
          p_points: number
        }
        Returns: undefined
      }
      end_game: {
        Args: {
          p_closing_turn?: Json
          p_coop_won?: boolean
          p_device: string
          p_game: string
          p_scores: Json
          p_tie_break?: Json
          p_winners: string[]
        }
        Returns: undefined
      }
      enforce_rate_limit: {
        Args: { p_action: string; p_client: string; p_secret: string }
        Returns: {
          allowed: boolean
          retry_after_s: number
        }[]
      }
      game_is_ongoing: { Args: { p_game_id: string }; Returns: boolean }
      has_permission: { Args: { p_key: string }; Returns: boolean }
      has_real_permission: { Args: { p_key: string }; Returns: boolean }
      incident_for_notification: {
        Args: { p_incident_id: number; p_secret: string }
        Returns: Json
      }
      is_admin_role: { Args: { p_role_id: string }; Returns: boolean }
      is_connector_call: { Args: never; Returns: boolean }
      is_ip_blocked: { Args: { p_ip: unknown }; Returns: boolean }
      is_ip_blocked_for_server: {
        Args: { p_ip: unknown; p_secret: string }
        Returns: boolean
      }
      is_owner: { Args: never; Returns: boolean }
      issue_login_pass: {
        Args: {
          p_auth_code: string
          p_change_sent_at?: string
          p_city: string
          p_country: string
          p_email: string
          p_ip: unknown
          p_new_email?: string
          p_secret: string
          p_user_agent: string
          p_via: string
        }
        Returns: string
      }
      login_account_of: {
        Args: { p_auth_code: string; p_email: string }
        Returns: string
      }
      lock_game_at: {
        Args: { p_from: Json; p_game: string }
        Returns: Database["public"]["Tables"]["games"]["Row"]
      }
      login_gate: { Args: { event: Json }; Returns: Json }
      mcp_client: {
        Args: { p_client_id: string; p_redirect_uri: string }
        Returns: {
          name: string
        }[]
      }
      mcp_exchange_code: {
        Args: {
          p_client_id: string
          p_code: string
          p_redirect_uri: string
          p_verifier: string
        }
        Returns: {
          access_token: string
          expires_in: number
          refresh_token: string
        }[]
      }
      mcp_hash: { Args: { p_value: string }; Returns: string }
      mcp_issue_code: {
        Args: {
          p_client_id: string
          p_code_challenge: string
          p_redirect_uri: string
        }
        Returns: string
      }
      mcp_new_secret: { Args: { p_prefix: string }; Returns: string }
      mcp_new_tokens: {
        Args: { p_client_id: string; p_family: string; p_user_id: string }
        Returns: {
          access_token: string
          expires_in: number
          refresh_token: string
        }[]
      }
      mcp_refresh: {
        Args: { p_client_id: string; p_refresh_token: string }
        Returns: {
          access_token: string
          expires_in: number
          refresh_token: string
        }[]
      }
      mcp_register_client: {
        Args: { p_name: string; p_redirect_uris: string[] }
        Returns: string
      }
      mcp_register_client_gated: {
        Args: { p_name: string; p_redirect_uris: string[]; p_secret: string }
        Returns: string
      }
      mcp_resolve_token: { Args: { p_access_token: string }; Returns: string }
      my_account_events: {
        Args: { p_limit?: number }
        Returns: {
          city: string
          country: string
          detail: Json
          id: number
          kind: string
          occurred_at: string
          user_agent: string
        }[]
      }
      my_mcp_connections: {
        Args: never
        Returns: {
          client_name: string
          family: string
          granted_at: string
          last_used_at: string
        }[]
      }
      my_permissions: { Args: never; Returns: string[] }
      my_roles: {
        Args: never
        Returns: {
          description: string
          id: string
          label: string
        }[]
      }
      my_sessions: {
        Args: never
        Returns: {
          created_at: string
          current: boolean
          id: string
          last_active_at: string
          user_agent: string
        }[]
      }
      open_stage: {
        Args: { p_game: string; p_stage: number }
        Returns: undefined
      }
      owner_block_account: {
        Args: { p_until: string; p_user_id: string }
        Returns: undefined
      }
      owner_block_ip: {
        Args: { p_incident_id?: number; p_ip: unknown; p_until: string }
        Returns: undefined
      }
      owner_close_user_sessions: {
        Args: { p_user_id: string }
        Returns: number
      }
      owner_incident: { Args: { p_id: number }; Returns: Json }
      owner_incidents: {
        Args: { p_limit?: number }
        Returns: {
          actions_taken: string[]
          auth_method: string | null
          city: string | null
          country: string | null
          email: string | null
          handled_at: string | null
          handled_by: string | null
          id: number
          ip: unknown
          ip_verified: boolean
          kind: string | null
          notified_at: string | null
          occurred_at: string | null
          processed_at: string | null
          session_id: string | null
          user_agent: string | null
          user_id: string | null
        }[]
        SetofOptions: {
          from: "*"
          to: "security_incidents"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      owner_mark_incident_handled: {
        Args: { p_id: number }
        Returns: undefined
      }
      owner_revoke_all_sessions: {
        Args: { p_user_id: string }
        Returns: number
      }
      owner_revoke_session: {
        Args: { p_session_id: string }
        Returns: undefined
      }
      owner_session_ips: { Args: never; Returns: unknown[] }
      owner_sessions: {
        Args: never
        Returns: {
          banned_until: string
          city: string
          country: string
          created_at: string
          email: string
          ip: unknown
          ip_verified: boolean
          last_active_at: string
          session_id: string
          user_agent: string
          user_id: string
        }[]
      }
      owner_unblock_account: { Args: { p_user_id: string }; Returns: undefined }
      owner_unblock_ip: { Args: { p_ip: unknown }; Returns: undefined }
      process_security_incidents: { Args: never; Returns: number }
      purge_security_history: { Args: never; Returns: undefined }
      record_closing_turn: {
        Args: {
          p_closing_turn: Json
          p_game: string
          p_player: string
          p_round: number
          p_stage: number
          p_turn: number
        }
        Returns: undefined
      }
      release_scoring: {
        Args: { p_device: string; p_game: string }
        Returns: undefined
      }
      remove_drawn_milestone: {
        Args: { p_boardgame: string; p_key: string }
        Returns: undefined
      }
      report_app_refusal: {
        Args: { p_auth_code: string; p_email: string; p_secret: string }
        Returns: undefined
      }
      reserve_csp_alert: {
        Args: { p_blocked: string; p_directive: string; p_secret: string }
        Returns: Json
      }
      resume_game: {
        Args: { p_device: string; p_game: string }
        Returns: number
      }
      retire_current_address_code: {
        Args: { p_email: string; p_secret: string }
        Returns: undefined
      }
      revoke_login_pass: {
        Args: {
          p_auth_code: string
          p_email: string
          p_ip: unknown
          p_secret: string
        }
        Returns: undefined
      }
      revoke_my_mcp_connection: {
        Args: { p_family: string }
        Returns: undefined
      }
      revoke_my_other_sessions: { Args: never; Returns: number }
      revoke_my_session: { Args: { p_session: string }; Returns: undefined }
      revoke_user_mcp_tokens: {
        Args: { p_by: string; p_user_id: string }
        Returns: number
      }
      server_ips: { Args: never; Returns: unknown[] }
      set_game_seat_order: {
        Args: { p_game: string; p_players: string[] }
        Returns: undefined
      }
      set_role_permissions: {
        Args: {
          p_description?: string
          p_expected_keys?: string[]
          p_label?: string
          p_permission_keys: string[]
          p_role_id: string
        }
        Returns: undefined
      }
      simulated_role_ids: { Args: never; Returns: string[] }
      start_role_simulation: { Args: { p_role_ids: string[] }; Returns: string }
      stop_game: {
        Args: { p_closing_turn?: Json; p_from?: Json; p_game: string }
        Returns: undefined
      }
      stop_role_simulation: { Args: never; Returns: undefined }
      undo_turn: {
        Args: { p_from_turn: number; p_game: string }
        Returns: number
      }
      write_incident_autonomously: { Args: { p_row: Json }; Returns: undefined }
    }
    Enums: {
      [_ in never]: never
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
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never = never,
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
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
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
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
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
  EnumName extends DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never = never,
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
  CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  graphql_public: {
    Enums: {},
  },
  public: {
    Enums: {},
  },
} as const

