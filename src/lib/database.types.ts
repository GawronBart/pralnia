
export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[]

export type Database = {
  
  "graphql_public": {
          Tables: {
            [_ in never]: never
          }
          Views: {
            [_ in never]: never
          }
          Functions: {
            "graphql":
{ Args: { "extensions"?: Json,"operationName"?: string,"query"?: string,"variables"?: Json }; Returns: Json
                           }
          }
          Enums: {
            [_ in never]: never
          }
          CompositeTypes: {
            [_ in never]: never
          }
        },"public": {
          Tables: {
            "admin_emails": {
                  Row: {
                    "created_at": string,"email": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"email": string
                  }
                  Update: {
                    "created_at"?: string,"email"?: string
                  }
                  Relationships: [
                    
                  ]
                },"bookings": {
                  Row: {
                    "confirmed_at": string | null,"created_at": string,"created_by": string | null,"detail": string | null,"ended_at": string | null,"ended_by": string | null,"first_hour": number,"hours": number,"id": string,"machine": number,"room_code": string,"sheet_tab": string | null,"slot_date": string,"status": string
                  }
                  ComputedFields: never
                  Insert: {
                    "confirmed_at"?: string | null,"created_at"?: string,"created_by"?: string | null,"detail"?: string | null,"ended_at"?: string | null,"ended_by"?: string | null,"first_hour": number,"hours": number,"id"?: string,"machine": number,"room_code": string,"sheet_tab"?: string | null,"slot_date": string,"status"?: string
                  }
                  Update: {
                    "confirmed_at"?: string | null,"created_at"?: string,"created_by"?: string | null,"detail"?: string | null,"ended_at"?: string | null,"ended_by"?: string | null,"first_hour"?: number,"hours"?: number,"id"?: string,"machine"?: number,"room_code"?: string,"sheet_tab"?: string | null,"slot_date"?: string,"status"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "bookings_room_code_fkey"
      columns: ["room_code"]
isOneToOne: false
      referencedRelation: "rooms"
      referencedColumns: ["code"]
    }
                  ]
                },"drying_sessions": {
                  Row: {
                    "collected_at": string | null,"collected_by": string | null,"collected_photo_path": string | null,"created_by": string | null,"from_slot_end": boolean,"id": string,"photo_path": string | null,"photos_deleted_at": string | null,"room_code": string,"slot_id": number | null,"started_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "collected_at"?: string | null,"collected_by"?: string | null,"collected_photo_path"?: string | null,"created_by"?: string | null,"from_slot_end"?: boolean,"id"?: string,"photo_path"?: string | null,"photos_deleted_at"?: string | null,"room_code": string,"slot_id"?: number | null,"started_at"?: string
                  }
                  Update: {
                    "collected_at"?: string | null,"collected_by"?: string | null,"collected_photo_path"?: string | null,"created_by"?: string | null,"from_slot_end"?: boolean,"id"?: string,"photo_path"?: string | null,"photos_deleted_at"?: string | null,"room_code"?: string,"slot_id"?: number | null,"started_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "drying_sessions_room_code_fkey"
      columns: ["room_code"]
isOneToOne: false
      referencedRelation: "rooms"
      referencedColumns: ["code"]
    },{
      foreignKeyName: "drying_sessions_slot_id_fkey"
      columns: ["slot_id"]
isOneToOne: false
      referencedRelation: "schedule_slots"
      referencedColumns: ["id"]
    }
                  ]
                },"invites": {
                  Row: {
                    "created_at": string,"created_by": string | null,"disabled_at": string | null,"expires_at": string | null,"id": string,"max_uses": number | null,"token": string,"uses": number
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"disabled_at"?: string | null,"expires_at"?: string | null,"id"?: string,"max_uses"?: number | null,"token"?: string,"uses"?: number
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"disabled_at"?: string | null,"expires_at"?: string | null,"id"?: string,"max_uses"?: number | null,"token"?: string,"uses"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "invites_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"notification_deliveries": {
                  Row: {
                    "channel": string,"created_at": string,"detail": string | null,"dispatch_id": number,"id": number,"status": string,"user_id": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "channel": string,"created_at"?: string,"detail"?: string | null,"dispatch_id": number,"id"?: never,"status": string,"user_id"?: string | null
                  }
                  Update: {
                    "channel"?: string,"created_at"?: string,"detail"?: string | null,"dispatch_id"?: number,"id"?: never,"status"?: string,"user_id"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "notification_deliveries_dispatch_id_fkey"
      columns: ["dispatch_id"]
isOneToOne: false
      referencedRelation: "notification_dispatches"
      referencedColumns: ["id"]
    }
                  ]
                },"notification_dispatches": {
                  Row: {
                    "block_date": string | null,"block_end": number | null,"block_first": number | null,"booking_id": string | null,"created_at": string,"id": number,"kind": string,"report_id": string | null,"room_code": string | null,"seq": number,"session_id": string | null,"slot_key": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "block_date"?: string | null,"block_end"?: number | null,"block_first"?: number | null,"booking_id"?: string | null,"created_at"?: string,"id"?: never,"kind": string,"report_id"?: string | null,"room_code"?: string | null,"seq"?: number,"session_id"?: string | null,"slot_key"?: string | null
                  }
                  Update: {
                    "block_date"?: string | null,"block_end"?: number | null,"block_first"?: number | null,"booking_id"?: string | null,"created_at"?: string,"id"?: never,"kind"?: string,"report_id"?: string | null,"room_code"?: string | null,"seq"?: number,"session_id"?: string | null,"slot_key"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "notification_dispatches_booking_id_fkey"
      columns: ["booking_id"]
isOneToOne: false
      referencedRelation: "bookings"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "notification_dispatches_report_id_fkey"
      columns: ["report_id"]
isOneToOne: false
      referencedRelation: "still_hanging_reports"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "notification_dispatches_session_id_fkey"
      columns: ["session_id"]
isOneToOne: false
      referencedRelation: "drying_sessions"
      referencedColumns: ["id"]
    }
                  ]
                },"profiles": {
                  Row: {
                    "blocked_at": string | null,"blocked_by": string | null,"created_at": string,"device_no": number,"email": string | null,"id": string,"index_no": string | null,"invite_id": string | null,"last_seen_at": string | null,"locale": string,"privacy_accepted_at": string | null,"privacy_version": string | null,"role": Database["public"]['Enums']["user_role"],"room_changed_at": string | null,"room_code": string | null,"room_joined_at": string | null,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "blocked_at"?: string | null,"blocked_by"?: string | null,"created_at"?: string,"device_no"?: number,"email"?: string | null,"id": string,"index_no"?: never,"invite_id"?: string | null,"last_seen_at"?: string | null,"locale"?: string,"privacy_accepted_at"?: string | null,"privacy_version"?: string | null,"role"?: Database["public"]['Enums']["user_role"],"room_changed_at"?: string | null,"room_code"?: string | null,"room_joined_at"?: string | null,"updated_at"?: string
                  }
                  Update: {
                    "blocked_at"?: string | null,"blocked_by"?: string | null,"created_at"?: string,"device_no"?: number,"email"?: string | null,"id"?: string,"index_no"?: never,"invite_id"?: string | null,"last_seen_at"?: string | null,"locale"?: string,"privacy_accepted_at"?: string | null,"privacy_version"?: string | null,"role"?: Database["public"]['Enums']["user_role"],"room_changed_at"?: string | null,"room_code"?: string | null,"room_joined_at"?: string | null,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "profiles_invite_id_fkey"
      columns: ["invite_id"]
isOneToOne: false
      referencedRelation: "invites"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "profiles_room_code_fkey"
      columns: ["room_code"]
isOneToOne: false
      referencedRelation: "rooms"
      referencedColumns: ["code"]
    }
                  ]
                },"push_subscriptions": {
                  Row: {
                    "auth": string,"created_at": string,"endpoint": string,"id": string,"last_success_at": string | null,"p256dh": string,"user_agent": string | null,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "auth": string,"created_at"?: string,"endpoint": string,"id"?: string,"last_success_at"?: string | null,"p256dh": string,"user_agent"?: string | null,"user_id": string
                  }
                  Update: {
                    "auth"?: string,"created_at"?: string,"endpoint"?: string,"id"?: string,"last_success_at"?: string | null,"p256dh"?: string,"user_agent"?: string | null,"user_id"?: string
                  }
                  Relationships: [
                    
                  ]
                },"room_aliases": {
                  Row: {
                    "created_at": string,"created_by": string | null,"normalized_raw": string,"room_code": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"normalized_raw": string,"room_code": string
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"normalized_raw"?: string,"room_code"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "room_aliases_room_code_fkey"
      columns: ["room_code"]
isOneToOne: false
      referencedRelation: "rooms"
      referencedColumns: ["code"]
    }
                  ]
                },"room_changes": {
                  Row: {
                    "by_admin": boolean,"changed_at": string,"changed_by": string | null,"id": number,"new_room": string | null,"old_room": string | null,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "by_admin": boolean,"changed_at"?: string,"changed_by"?: string | null,"id"?: never,"new_room"?: string | null,"old_room"?: string | null,"user_id": string
                  }
                  Update: {
                    "by_admin"?: boolean,"changed_at"?: string,"changed_by"?: string | null,"id"?: never,"new_room"?: string | null,"old_room"?: string | null,"user_id"?: string
                  }
                  Relationships: [
                    
                  ]
                },"rooms": {
                  Row: {
                    "active": boolean,"code": string,"created_at": string,"seats": number
                  }
                  ComputedFields: never
                  Insert: {
                    "active"?: boolean,"code": string,"created_at"?: string,"seats"?: number
                  }
                  Update: {
                    "active"?: boolean,"code"?: string,"created_at"?: string,"seats"?: number
                  }
                  Relationships: [
                    
                  ]
                },"schedule_columns": {
                  Row: {
                    "first_hour": number,"last_hour": number,"machine": number,"sheet_tab": string,"slot_date": string,"synced_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "first_hour": number,"last_hour": number,"machine": number,"sheet_tab": string,"slot_date": string,"synced_at"?: string
                  }
                  Update: {
                    "first_hour"?: number,"last_hour"?: number,"machine"?: number,"sheet_tab"?: string,"slot_date"?: string,"synced_at"?: string
                  }
                  Relationships: [
                    
                  ]
                },"schedule_slots": {
                  Row: {
                    "hour": number,"id": number,"machine": number,"normalized_value": string,"raw_value": string,"room_code": string | null,"segment_rooms": (string)[],"sheet_tab": string | null,"slot_date": string,"status": string,"synced_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "hour": number,"id"?: never,"machine": number,"normalized_value": string,"raw_value": string,"room_code"?: string | null,"segment_rooms"?: (string)[],"sheet_tab"?: string | null,"slot_date": string,"status": string,"synced_at"?: string
                  }
                  Update: {
                    "hour"?: number,"id"?: never,"machine"?: number,"normalized_value"?: string,"raw_value"?: string,"room_code"?: string | null,"segment_rooms"?: (string)[],"sheet_tab"?: string | null,"slot_date"?: string,"status"?: string,"synced_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "schedule_slots_room_code_fkey"
      columns: ["room_code"]
isOneToOne: false
      referencedRelation: "rooms"
      referencedColumns: ["code"]
    }
                  ]
                },"settings": {
                  Row: {
                    "admin_escalation_reminder": number,"after_wash_max": number,"after_wash_minutes": number | null,"after_wash_repeat_minutes": number,"booking_cancel_deadline_minutes": number | null,"booking_reminder_minutes": number | null,"bookings_mode": string,"collect_reminder_time": string,"day_boundary_time": string,"hang_grace_minutes": number | null,"id": boolean,"photo_retention_days": number,"quiet_hours_end": string,"quiet_hours_start": string,"repeat_interval_minutes": (number)[],"session_retention_days": number,"sheet_url": string | null,"updated_at": string,"updated_by": string | null,"wash_device_code_1": string | null,"wash_device_code_2": string | null,"wash_device_code_3": string | null,"wash_device_code_4": string | null,"wash_help_url": string | null,"wash_help_url_en": string | null,"wash_url": string | null,"wash_url_machine_1": string | null,"wash_url_machine_2": string | null,"wash_url_machine_3": string | null,"wash_url_machine_4": string | null,"weekly_washes_per_person": number | null
                  }
                  ComputedFields: never
                  Insert: {
                    "admin_escalation_reminder"?: number,"after_wash_max"?: number,"after_wash_minutes"?: number | null,"after_wash_repeat_minutes"?: number,"booking_cancel_deadline_minutes"?: number | null,"booking_reminder_minutes"?: number | null,"bookings_mode"?: string,"collect_reminder_time"?: string,"day_boundary_time"?: string,"hang_grace_minutes"?: number | null,"id"?: boolean,"photo_retention_days"?: number,"quiet_hours_end"?: string,"quiet_hours_start"?: string,"repeat_interval_minutes"?: (number)[],"session_retention_days"?: number,"sheet_url"?: string | null,"updated_at"?: string,"updated_by"?: string | null,"wash_device_code_1"?: string | null,"wash_device_code_2"?: string | null,"wash_device_code_3"?: string | null,"wash_device_code_4"?: string | null,"wash_help_url"?: string | null,"wash_help_url_en"?: string | null,"wash_url"?: string | null,"wash_url_machine_1"?: string | null,"wash_url_machine_2"?: string | null,"wash_url_machine_3"?: string | null,"wash_url_machine_4"?: string | null,"weekly_washes_per_person"?: number | null
                  }
                  Update: {
                    "admin_escalation_reminder"?: number,"after_wash_max"?: number,"after_wash_minutes"?: number | null,"after_wash_repeat_minutes"?: number,"booking_cancel_deadline_minutes"?: number | null,"booking_reminder_minutes"?: number | null,"bookings_mode"?: string,"collect_reminder_time"?: string,"day_boundary_time"?: string,"hang_grace_minutes"?: number | null,"id"?: boolean,"photo_retention_days"?: number,"quiet_hours_end"?: string,"quiet_hours_start"?: string,"repeat_interval_minutes"?: (number)[],"session_retention_days"?: number,"sheet_url"?: string | null,"updated_at"?: string,"updated_by"?: string | null,"wash_device_code_1"?: string | null,"wash_device_code_2"?: string | null,"wash_device_code_3"?: string | null,"wash_device_code_4"?: string | null,"wash_help_url"?: string | null,"wash_help_url_en"?: string | null,"wash_url"?: string | null,"wash_url_machine_1"?: string | null,"wash_url_machine_2"?: string | null,"wash_url_machine_3"?: string | null,"wash_url_machine_4"?: string | null,"weekly_washes_per_person"?: number | null
                  }
                  Relationships: [
                    
                  ]
                },"sheet_issues": {
                  Row: {
                    "candidates": (string)[],"example_raw": string,"first_seen": string,"kind": string,"last_seen": string,"normalized_value": string,"occurrences": number,"resolution": string | null,"resolved_at": string | null,"resolved_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "candidates"?: (string)[],"example_raw": string,"first_seen"?: string,"kind": string,"last_seen"?: string,"normalized_value": string,"occurrences"?: number,"resolution"?: string | null,"resolved_at"?: string | null,"resolved_by"?: string | null
                  }
                  Update: {
                    "candidates"?: (string)[],"example_raw"?: string,"first_seen"?: string,"kind"?: string,"last_seen"?: string,"normalized_value"?: string,"occurrences"?: number,"resolution"?: string | null,"resolved_at"?: string | null,"resolved_by"?: string | null
                  }
                  Relationships: [
                    
                  ]
                },"sheet_sync_runs": {
                  Row: {
                    "content_hash": string | null,"error": string | null,"finished_at": string | null,"id": number,"issues": number,"slots": number,"started_at": string,"status": string,"tabs": (string)[]
                  }
                  ComputedFields: never
                  Insert: {
                    "content_hash"?: string | null,"error"?: string | null,"finished_at"?: string | null,"id"?: never,"issues"?: number,"slots"?: number,"started_at"?: string,"status": string,"tabs"?: (string)[]
                  }
                  Update: {
                    "content_hash"?: string | null,"error"?: string | null,"finished_at"?: string | null,"id"?: never,"issues"?: number,"slots"?: number,"started_at"?: string,"status"?: string,"tabs"?: (string)[]
                  }
                  Relationships: [
                    
                  ]
                },"still_hanging_reports": {
                  Row: {
                    "id": string,"note": string | null,"photo_path": string | null,"reported_at": string,"reported_by": string | null,"resolution": string | null,"resolved_at": string | null,"resolved_by": string | null,"session_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "id"?: string,"note"?: string | null,"photo_path"?: string | null,"reported_at"?: string,"reported_by"?: string | null,"resolution"?: string | null,"resolved_at"?: string | null,"resolved_by"?: string | null,"session_id": string
                  }
                  Update: {
                    "id"?: string,"note"?: string | null,"photo_path"?: string | null,"reported_at"?: string,"reported_by"?: string | null,"resolution"?: string | null,"resolved_at"?: string | null,"resolved_by"?: string | null,"session_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "still_hanging_reports_session_id_fkey"
      columns: ["session_id"]
isOneToOne: false
      referencedRelation: "drying_sessions"
      referencedColumns: ["id"]
    }
                  ]
                }
          }
          Views: {
            [_ in never]: never
          }
          Functions: {
            "accept_privacy":
{ Args: { "version": string }; Returns: undefined
                           },
"accept_sheet_rooms":
{ Args: { "codes": (string)[] }; Returns: number
                           },
"admin_limit_violations":
{ Args: { "from_date": string,"to_date": string }; Returns: {
              "limit_washes": number,"room_code": string,"washes": number,"week_start": string
            }[]
                           },
"admin_recipients":
{ Args: Record<PropertyKey, never>; Returns: {
              "email": string,"user_id": string
            }[]
                           },
"after_quiet":
{ Args: { "quiet_end": string,"quiet_start": string,"t": string }; Returns: string
                           },
"apply_schedule":
{ Args: { "columns"?: Json,"dates": (string)[],"issues": Json,"read_at"?: string,"slots": Json }; Returns: number
                           },
"assert_caller":
{ Args: { "photo_path"?: string }; Returns: {
              "blocked_at": string | null,
"blocked_by": string | null,
"created_at": string,
"device_no": number,
"email": string | null,
"id": string,
"index_no": string | null,
"invite_id": string | null,
"last_seen_at": string | null,
"locale": string,
"privacy_accepted_at": string | null,
"privacy_version": string | null,
"role": Database["public"]['Enums']["user_role"],
"room_changed_at": string | null,
"room_code": string | null,
"room_joined_at": string | null,
"updated_at": string
            }
                          SetofOptions: {
        from: "*"
        to: "profiles"
        isOneToOne: true
        isSetofReturn: false
      } },
"begin_booking":
{ Args: { "first_hour": number,"hours": number,"machine": number,"slot_date": string,"user_id": string }; Returns: {
              "confirmed_at": string | null,
"created_at": string,
"created_by": string | null,
"detail": string | null,
"ended_at": string | null,
"ended_by": string | null,
"first_hour": number,
"hours": number,
"id": string,
"machine": number,
"room_code": string,
"sheet_tab": string | null,
"slot_date": string,
"status": string
            }
                          SetofOptions: {
        from: "*"
        to: "bookings"
        isOneToOne: true
        isSetofReturn: false
      } },
"block_after_due":
{ Args: Record<PropertyKey, never>; Returns: {
              "booking_ids": (string)[],"end_hour": number,"first_hour": number,"has_sheet": boolean,"machines": (number)[],"room_code": string,"seq": number,"slot_date": string
            }[]
                           },
"block_device":
{ Args: { "device": string }; Returns: undefined
                           },
"block_last_sent":
{ Args: { "end_hour": number,"first_hour": number,"kind": string,"room_code": string,"slot_date": string }; Returns: string
                           },
"block_next_seq":
{ Args: { "booking_ids": (string)[],"end_hour": number,"first_hour": number,"kind": string,"room_code": string,"slot_date": string }; Returns: number
                           },
"block_recipients":
{ Args: { "booking_ids": (string)[],"has_sheet": boolean,"room_code": string }; Returns: {
              "locale": string,"user_id": string
            }[]
                           },
"block_reminders_due":
{ Args: Record<PropertyKey, never>; Returns: {
              "booking_ids": (string)[],"end_hour": number,"first_hour": number,"has_sheet": boolean,"machines": (number)[],"room_code": string,"slot_date": string
            }[]
                           },
"booking_actor":
{ Args: { "user_id": string }; Returns: {
              "blocked_at": string | null,
"blocked_by": string | null,
"created_at": string,
"device_no": number,
"email": string | null,
"id": string,
"index_no": string | null,
"invite_id": string | null,
"last_seen_at": string | null,
"locale": string,
"privacy_accepted_at": string | null,
"privacy_version": string | null,
"role": Database["public"]['Enums']["user_role"],
"room_changed_at": string | null,
"room_code": string | null,
"room_joined_at": string | null,
"updated_at": string
            }
                          SetofOptions: {
        from: "*"
        to: "profiles"
        isOneToOne: true
        isSetofReturn: false
      } },
"booking_change_recipients":
{ Args: { "booking_id": string }; Returns: {
              "locale": string,"user_id": string
            }[]
                           },
"booking_changes_to_notify":
{ Args: { "quiet_until"?: string }; Returns: {
              "booking_id": string,"detail": string,"first_hour": number,"hours": number,"machine": number,"room_code": string,"slot_date": string,"status": string
            }[]
                           },
"booking_grid":
{ Args: { "from_date": string,"to_date": string }; Returns: {
              "hour": number,"label": string,"machine": number,"mine": boolean,"slot_date": string
            }[]
                           },
"booking_limit_problem":
{ Args: { "hours": number,"room": string,"slot_date": string }; Returns: string
                           },
"check_cancel_booking":
{ Args: { "booking_id": string,"user_id": string }; Returns: {
              "confirmed_at": string | null,
"created_at": string,
"created_by": string | null,
"detail": string | null,
"ended_at": string | null,
"ended_by": string | null,
"first_hour": number,
"hours": number,
"id": string,
"machine": number,
"room_code": string,
"sheet_tab": string | null,
"slot_date": string,
"status": string
            }
                          SetofOptions: {
        from: "*"
        to: "bookings"
        isOneToOne: true
        isSetofReturn: false
      } },
"claim_block_dispatch":
{ Args: { "booking_ids": (string)[],"end_hour": number,"first_hour": number,"has_sheet": boolean,"kind": string,"room_code": string,"seq": number,"slot_date": string }; Returns: number
                           },
"claim_booking_dispatch":
{ Args: { "booking_id": string,"kind": string }; Returns: number
                           },
"claim_dispatch":
{ Args: { "kind": string,"report_id": string,"seq": number,"session_id": string }; Returns: number
                           },
"claim_sheet_sync":
{ Args: { "min_interval_seconds"?: number }; Returns: number
                           },
"collect_drying":
{ Args: { "photo_path"?: string,"session_id": string }; Returns: undefined
                           },
"collect_reminder_at":
{ Args: { "evening": number,"started_at": string }; Returns: string
                           },
"collect_reminder_schedule":
{ Args: { "at_time"?: string,"started_at": string }; Returns: {
              "due_at": string,"due_k": number,"next_at": string,"next_k": number
            }[]
                           },
"collect_reminders":
{ Args: { "session_ids": (string)[] }; Returns: {
              "first_passed": boolean,"next_at": string,"session_id": string
            }[]
                           },
"confirm_booking":
{ Args: { "booking_id": string,"sheet_tab": string }; Returns: undefined
                           },
"create_invite":
{ Args: { "days"?: number,"max_uses"?: number,"no_expiry"?: boolean }; Returns: {
              "created_at": string,
"created_by": string | null,
"disabled_at": string | null,
"expires_at": string | null,
"id": string,
"max_uses": number | null,
"token": string,
"uses": number
            }
                          SetofOptions: {
        from: "*"
        to: "invites"
        isOneToOne: true
        isSetofReturn: false
      } },
"current_user_access_status":
{ Args: Record<PropertyKey, never>; Returns: string
                           },
"current_user_has_access":
{ Args: Record<PropertyKey, never>; Returns: boolean
                           },
"default_room_seats":
{ Args: { "code": string }; Returns: number
                           },
"disable_invite":
{ Args: { "invite_id": string }; Returns: undefined
                           },
"fail_booking":
{ Args: { "booking_id": string,"detail": string }; Returns: undefined
                           },
"finish_cancel_booking":
{ Args: { "booking_id": string,"user_id": string }; Returns: undefined
                           },
"forget_purged_photos":
{ Args: { "paths": (string)[] }; Returns: undefined
                           },
"hook_before_user_created":
{ Args: { "event": Json }; Returns: Json
                           },
"hook_custom_access_token":
{ Args: { "event": Json }; Returns: Json
                           },
"ignore_sheet_issue":
{ Args: { "normalized_value": string }; Returns: undefined
                           },
"invoke_edge_function":
{ Args: { "name": string }; Returns: number
                           },
"is_admin":
{ Args: Record<PropertyKey, never>; Returns: boolean
                           },
"is_admin_email":
{ Args: { "email": string }; Returns: boolean
                           },
"is_allowed_email":
{ Args: { "email": string }; Returns: boolean
                           },
"is_allowed_push_endpoint":
{ Args: { "endpoint": string }; Returns: boolean
                           },
"limit_violations":
{ Args: { "from_date": string,"to_date": string }; Returns: {
              "limit_washes": number,"room_code": string,"washes": number,"week_start": string
            }[]
                           },
"my_booking_quota":
{ Args: { "week_start": string }; Returns: {
              "limit_washes": number,"room_code": string,"used_washes": number
            }[]
                           },
"my_recent_blocks":
{ Args: Record<PropertyKey, never>; Returns: {
              "end_hour": number,"ends_at": string,"first_hour": number,"hide_at": string,"machines": (number)[],"slot_date": string
            }[]
                           },
"my_sheet_entries":
{ Args: { "from_date": string }; Returns: {
              "first_hour": number,"hours": number,"machine": number,"slot_date": string
            }[]
                           },
"my_upcoming_blocks":
{ Args: Record<PropertyKey, never>; Returns: {
              "end_hour": number,"ends_at": string,"first_hour": number,"machines": (number)[],"slot_date": string,"starts_at": string
            }[]
                           },
"new_invite_token":
{ Args: Record<PropertyKey, never>; Returns: string
                           },
"phone_may_join":
{ Args: { "room": string,"token": string }; Returns: boolean
                           },
"photos_due_for_purge":
{ Args: { "max_rows"?: number }; Returns: string[]
                           },
"profile_has_access":
{ Args: { "user_id": string }; Returns: boolean
                           },
"purge_old_sessions":
{ Args: Record<PropertyKey, never>; Returns: number
                           },
"rack_overview":
{ Args: Record<PropertyKey, never>; Returns: {
              "collected_at": string,"id": string,"reported_by_me": boolean,"room_code": string,"started_at": string
            }[]
                           },
"reconcile_bookings":
{ Args: { "read_at": string }; Returns: number
                           },
"reminder_state":
{ Args: Record<PropertyKey, never>; Returns: {
              "due_reminder": number,"escalate": boolean,"reminded": boolean,"reminders_sent": number,"room_code": string,"session_id": string,"started_at": string
            }[]
                           },
"report_still_hanging":
{ Args: { "note"?: string,"photo_path"?: string,"session_id": string }; Returns: string
                           },
"reports_to_notify":
{ Args: Record<PropertyKey, never>; Returns: {
              "note": string,"report_id": string,"reported_at": string,"room_code": string
            }[]
                           },
"resolve_sheet_issue":
{ Args: { "normalized_value": string,"room_code": string }; Returns: undefined
                           },
"resolve_still_hanging":
{ Args: { "report_id": string,"resolution": string }; Returns: undefined
                           },
"room_blocks":
{ Args: { "from_date": string,"to_date": string }; Returns: {
              "booking_ids": (string)[],"end_hour": number,"first_hour": number,"has_sheet": boolean,"machines": (number)[],"room_code": string,"slot_date": string
            }[]
                           },
"room_choices":
{ Args: { "token"?: string }; Returns: {
              "aliases": (string)[],"code": string
            }[]
                           },
"room_wash_limit":
{ Args: { "room": string }; Returns: number
                           },
"room_washes":
{ Args: { "from_date": string,"room": string,"to_date": string }; Returns: number
                           },
"save_push_subscription":
{ Args: { "auth": string,"endpoint": string,"p256dh": string,"user_agent"?: string }; Returns: undefined
                           },
"session_recipients":
{ Args: { "session_id": string }; Returns: {
              "locale": string,"user_id": string
            }[]
                           },
"set_locale":
{ Args: { "locale": string }; Returns: undefined
                           },
"sheet_entries":
{ Args: { "from_date": string,"to_date": string }; Returns: {
              "first_hour": number,"hours": number,"machine": number,"room_code": string,"slot_date": string
            }[]
                           },
"slot_start":
{ Args: { "hour": number,"slot_date": string }; Returns: string
                           },
"start_drying":
{ Args: { "photo_path"?: string }; Returns: string
                           },
"unblock_device":
{ Args: { "device": string }; Returns: undefined
                           },
"undo_collect":
{ Args: { "session_id": string }; Returns: string
                           },
"working_invite":
{ Args: { "token": string }; Returns: string
                           }
          }
          Enums: {
            "user_role": "resident"|"admin"
          }
          CompositeTypes: {
            [_ in never]: never
          }
        }
}

type DatabaseWithoutInternals = Omit<Database, '__InternalSupabase'>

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
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
  ? (DefaultSchema["Tables"] & DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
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
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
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
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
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
    : never = never
> = DefaultSchemaEnumNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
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
    : never = never
> = PublicCompositeTypeNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
  ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
  : never

export const Constants = {
  "graphql_public": {
          Enums: {
            
          }
        },"public": {
          Enums: {
            "user_role": ["resident", "admin"]
          }
        }
} as const
