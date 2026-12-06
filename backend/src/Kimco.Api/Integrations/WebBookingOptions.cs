namespace Kimco.Api.Integrations;

/// <summary>
/// "WebBookings" configuration section: the website's online agenda (kimco.cl/agendar).
/// Uses the same site key and allowed origins as <see cref="WebLeadsOptions"/>.
/// </summary>
public class WebBookingOptions
{
    /// <summary>
    /// When false the website gets no free slots and asks for a preferred date instead
    /// (the request still arrives in the ERP). Turn on once the workshop address and hours are final.
    /// </summary>
    public bool OnlineSlots { get; set; }

    /// <summary>IANA time zone of the workshop.</summary>
    public string TimeZone { get; set; } = "America/Santiago";

    /// <summary>Opening hours per day, e.g. "Monday": "09:00-13:00,14:00-18:00". Days not listed are closed.</summary>
    public Dictionary<string, string> Hours { get; set; } = new()
    {
        ["Monday"] = "09:00-13:00,14:00-18:00",
        ["Tuesday"] = "09:00-13:00,14:00-18:00",
        ["Wednesday"] = "09:00-13:00,14:00-18:00",
        ["Thursday"] = "09:00-13:00,14:00-18:00",
        ["Friday"] = "09:00-13:00,14:00-18:00",
        ["Saturday"] = "09:00-13:00",
    };

    /// <summary>Closed dates (holidays), "yyyy-MM-dd".</summary>
    public string[] ClosedDates { get; set; } = [];

    /// <summary>Granularity of the start times offered.</summary>
    public int SlotMinutes { get; set; } = 60;

    /// <summary>Vehicles that can be worked on at the same time.</summary>
    public int Bays { get; set; } = 1;

    /// <summary>Workshop time for every 4 tires (about 1 hour).</summary>
    public int MinutesPer4Tires { get; set; } = 60;

    /// <summary>Time blocked to receive tires that are left at the workshop.</summary>
    public int DropOffMinutes { get; set; } = 30;

    /// <summary>Time blocked for a fleet evaluation meeting.</summary>
    public int EvaluationMinutes { get; set; } = 60;

    /// <summary>Longest single workshop booking offered online; bigger jobs are coordinated by the team.</summary>
    public int MaxOnlineMinutes { get; set; } = 240;

    /// <summary>Minimum notice before a slot can be taken online.</summary>
    public int MinNoticeHours { get; set; } = 18;

    /// <summary>How far ahead the website can book.</summary>
    public int MaxDaysAhead { get; set; } = 30;

    /// <summary>Message shown to the customer after a request.</summary>
    public string ThankYouMessage { get; set; } =
        "¡Listo! Recibimos tu solicitud de hora. Te contactaremos por WhatsApp o correo para confirmarla.";
}
