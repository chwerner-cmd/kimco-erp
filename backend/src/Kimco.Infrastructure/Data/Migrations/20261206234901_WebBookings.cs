using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Kimco.Infrastructure.Data.Migrations
{
    /// <inheritdoc />
    public partial class WebBookings : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.CreateTable(
                name: "BookingRequests",
                columns: table => new
                {
                    Id = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    Code = table.Column<string>(type: "nvarchar(20)", maxLength: 20, nullable: false),
                    Status = table.Column<string>(type: "nvarchar(32)", maxLength: 32, nullable: false),
                    Service = table.Column<string>(type: "nvarchar(32)", maxLength: 32, nullable: false),
                    IsCompany = table.Column<bool>(type: "bit", nullable: false),
                    VehicleType = table.Column<string>(type: "nvarchar(40)", maxLength: 40, nullable: false),
                    VehicleCount = table.Column<int>(type: "int", nullable: false),
                    Tires = table.Column<int>(type: "int", nullable: false),
                    TireSize = table.Column<string>(type: "nvarchar(60)", maxLength: 60, nullable: true),
                    Plate = table.Column<string>(type: "nvarchar(20)", maxLength: 20, nullable: true),
                    RequestedStart = table.Column<DateTime>(type: "datetime2", nullable: true),
                    PreferredDate = table.Column<DateOnly>(type: "date", nullable: true),
                    PreferredWindow = table.Column<string>(type: "nvarchar(20)", maxLength: 20, nullable: true),
                    DurationMinutes = table.Column<int>(type: "int", nullable: false),
                    FullName = table.Column<string>(type: "nvarchar(120)", maxLength: 120, nullable: false),
                    Email = table.Column<string>(type: "nvarchar(160)", maxLength: 160, nullable: true),
                    Phone = table.Column<string>(type: "nvarchar(40)", maxLength: 40, nullable: false),
                    Company = table.Column<string>(type: "nvarchar(160)", maxLength: 160, nullable: true),
                    CompanyTaxId = table.Column<string>(type: "nvarchar(20)", maxLength: 20, nullable: true),
                    Commune = table.Column<string>(type: "nvarchar(80)", maxLength: 80, nullable: true),
                    Notes = table.Column<string>(type: "nvarchar(1000)", maxLength: 1000, nullable: true),
                    SourceDetail = table.Column<string>(type: "nvarchar(200)", maxLength: 200, nullable: true),
                    ConsentAt = table.Column<DateTime>(type: "datetime2", nullable: false),
                    LeadId = table.Column<Guid>(type: "uniqueidentifier", nullable: true),
                    ClientId = table.Column<Guid>(type: "uniqueidentifier", nullable: true),
                    AppointmentId = table.Column<Guid>(type: "uniqueidentifier", nullable: true),
                    ReviewedById = table.Column<Guid>(type: "uniqueidentifier", nullable: true),
                    ReviewedAt = table.Column<DateTime>(type: "datetime2", nullable: true),
                    ReviewNote = table.Column<string>(type: "nvarchar(500)", maxLength: 500, nullable: true),
                    CreatedAt = table.Column<DateTime>(type: "datetime2", nullable: false),
                    UpdatedAt = table.Column<DateTime>(type: "datetime2", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_BookingRequests", x => x.Id);
                    table.ForeignKey(
                        name: "FK_BookingRequests_Appointments_AppointmentId",
                        column: x => x.AppointmentId,
                        principalTable: "Appointments",
                        principalColumn: "Id");
                    table.ForeignKey(
                        name: "FK_BookingRequests_Clients_ClientId",
                        column: x => x.ClientId,
                        principalTable: "Clients",
                        principalColumn: "Id");
                    table.ForeignKey(
                        name: "FK_BookingRequests_Leads_LeadId",
                        column: x => x.LeadId,
                        principalTable: "Leads",
                        principalColumn: "Id");
                    table.ForeignKey(
                        name: "FK_BookingRequests_Users_ReviewedById",
                        column: x => x.ReviewedById,
                        principalTable: "Users",
                        principalColumn: "Id");
                });

            migrationBuilder.CreateIndex(
                name: "IX_BookingRequests_AppointmentId",
                table: "BookingRequests",
                column: "AppointmentId");

            migrationBuilder.CreateIndex(
                name: "IX_BookingRequests_ClientId",
                table: "BookingRequests",
                column: "ClientId");

            migrationBuilder.CreateIndex(
                name: "IX_BookingRequests_Code",
                table: "BookingRequests",
                column: "Code",
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_BookingRequests_LeadId",
                table: "BookingRequests",
                column: "LeadId");

            migrationBuilder.CreateIndex(
                name: "IX_BookingRequests_ReviewedById",
                table: "BookingRequests",
                column: "ReviewedById");

            migrationBuilder.CreateIndex(
                name: "IX_BookingRequests_Status_RequestedStart",
                table: "BookingRequests",
                columns: new[] { "Status", "RequestedStart" });
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "BookingRequests");
        }
    }
}
