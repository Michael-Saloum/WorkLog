using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.Mvc;
using WorkLog.Models;

namespace WorkLog.Controllers
{
    [Authorize(Roles = "Admin")]
    public class AdminController : Controller
    {
        private readonly UserManager<AppUser> _userManager;
        private readonly RoleManager<IdentityRole> _roleManager;

        public AdminController(UserManager<AppUser> userManager,
                               RoleManager<IdentityRole> roleManager)
        {
            _userManager = userManager;
            _roleManager = roleManager;
        }

        public IActionResult Dashboard() => View();

        public async Task<IActionResult> Users()
        {
            var users = _userManager.Users.ToList();
            var userList = new List<UserWithRoleViewModel>();

            foreach (var user in users)
            {
                var roles = await _userManager.GetRolesAsync(user);
                userList.Add(new UserWithRoleViewModel
                {
                    Id = user.Id,
                    Email = user.Email ?? "",
                    FullName = user.FullName ?? "",
                    Role = roles.FirstOrDefault() ?? "User"
                });
            }

            return Json(userList);
        }


        [HttpPost]
        public async Task<IActionResult> PromoteUser([FromBody] UserActionRequest req)
        {
            var user = await _userManager.FindByIdAsync(req.UserId);
            if (user == null) return Json(new { success = false, message = "User not found" });

            await _userManager.RemoveFromRoleAsync(user, "User");
            await _userManager.AddToRoleAsync(user, "Admin");
            return Json(new { success = true });
        }

        [HttpPost]
        public async Task<IActionResult> DemoteUser([FromBody] UserActionRequest req)
        {
            var user = await _userManager.FindByIdAsync(req.UserId);
            if (user == null) return Json(new { success = false, message = "User not found" });

            if (user.Email == User.Identity!.Name)
                return Json(new { success = false, message = "You cannot demote yourself." });

            await _userManager.RemoveFromRoleAsync(user, "Admin");
            await _userManager.AddToRoleAsync(user, "User");
            return Json(new { success = true });
        }

        [HttpPost]
        public async Task<IActionResult> DeleteUser([FromBody] UserActionRequest req)
        {
            var user = await _userManager.FindByIdAsync(req.UserId);
            if (user == null) return Json(new { success = false, message = "User not found" });

            if (user.Email == User.Identity!.Name)
                return Json(new { success = false, message = "You cannot delete your own account." });

            await _userManager.DeleteAsync(user);
            return Json(new { success = true });
        }
    }

    public class UserWithRoleViewModel
    {
        public string Id { get; set; } = "";
        public string Email { get; set; } = "";
        public string FullName { get; set; } = "";
        public string Role { get; set; } = "";
    }

    public class UserActionRequest
    {
        public string UserId { get; set; } = "";
    }
}