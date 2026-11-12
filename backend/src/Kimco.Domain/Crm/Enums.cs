namespace Kimco.Domain.Crm;

public enum LeadStatus { New, Contacted, Qualified, Converted, Discarded }

public enum LeadSource { Web, Phone, Email, Referral, Event, Visit, Other }

public enum ClientStatus { Prospect, Active, Inactive }

public enum ActivityType { Note, Visit, Call, Email, Meeting, WhatsApp, StatusChange }

public enum FollowUpStatus { Pending, Done, Cancelled }

public enum Priority { Low, Normal, High }
