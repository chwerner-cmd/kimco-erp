using Kimco.Api.Contracts;
using Kimco.Api.Infrastructure;
using Kimco.Domain.Sales;
using Kimco.Domain.Users;
using Kimco.Api.Auth;
using Kimco.Infrastructure.Data;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace Kimco.Api.Controllers;

/// <summary>"How much have we done for this client": quotes, vehicles and wheels, for the client page.</summary>
[ApiController]
[Route("api/clients/{clientId:guid}/work")]
[Authorize]
public class ClientWorkController(KimcoDbContext db, FileUrlSigner signer) : ControllerBase
{
    private static readonly QuoteStatus[] Won = [QuoteStatus.Approved, QuoteStatus.InProgress, QuoteStatus.Completed];

    [HttpGet]
    public async Task<ActionResult<ClientWorkDto>> Get(Guid clientId)
    {
        if (!User.HasPermission(Permissions.QuotesView) && !User.HasPermission(Permissions.ClientsView)) return Forbid();
        if (!await db.Clients.VisibleTo(User).AnyAsync(c => c.Id == clientId)) return NotFound();

        var quotes = User.HasPermission(Permissions.QuotesView)
            ? await db.Quotes.AsNoTracking().VisibleTo(User).Where(q => q.ClientId == clientId)
                .OrderByDescending(q => q.Number).Take(100).ToListItemsAsync()
            : [];
        var vehicles = await db.Vehicles.AsNoTracking().Where(v => v.ClientId == clientId).OrderBy(v => v.Plate)
            .Select(v => new { V = v, Done = db.WheelRecords.Count(w => w.VehicleId == v.Id) }).ToListAsync();
        var recent = await db.WheelRecords.AsNoTracking().Where(w => w.ClientId == clientId).WithDetails()
            .OrderByDescending(w => w.WorkedAt).Take(50).ToListAsync();

        var all = db.Quotes.Where(q => q.ClientId == clientId);
        return new ClientWorkDto(clientId,
            await db.WheelRecords.CountAsync(w => w.ClientId == clientId),
            await all.CountAsync(),
            await all.Where(q => Won.Contains(q.Status)).SumAsync(q => (decimal?)q.Total) ?? 0,
            await all.Where(q => q.Status == QuoteStatus.Completed).SumAsync(q => q.InvoiceAmount) ?? 0,
            await db.WheelRecords.Where(w => w.ClientId == clientId).MaxAsync(w => (DateTime?)w.WorkedAt),
            quotes,
            vehicles.Select(v => v.V.ToDto(v.Done)).ToList(),
            recent.Select(w => w.ToDto(signer)).ToList());
    }
}
